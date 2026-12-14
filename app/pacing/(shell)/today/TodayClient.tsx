"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { ArrowDown, CheckCircle2, CircleDot, CircleSlash, MoreHorizontal, TriangleAlert, XCircle, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { PacingClientFilterUnavailable, PacingFilterEmptyState } from "@/components/pacing/PacingFilterResultMeta"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CHANNEL_LABEL, CHANNEL_ORDER, PaceBadge } from "@/components/pacing/lines/LineParts"
import { bookedLabel, LineTable, LineTableCard, type LineTableRow } from "@/components/pacing/lines/LineTable"
import { useScenarioPlanner } from "@/components/pacing/scenario/ScenarioPlannerContext"
import { useLineActions } from "@/components/pacing/lines/useLineActions"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"
import { markFor, type LineActionMark } from "@/lib/pacing/lines/lineActions"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import { campaignOverviewPath } from "@/lib/pacing/lines/campaignOverview"
import { lineDeepDiveHref } from "@/lib/pacing/lines/lineDeepDive"
import { compareIssues, isLineInFlight, lineIssue, type LineIssue, type LineIssueKind } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { pacingHref } from "@/lib/pacing/pacingHref"
import { pacingFiltersActive } from "@/lib/pacing/usePacingClientIdToNameMap"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { cn } from "@/lib/utils"

type Counter = "all" | "on_target" | Exclude<LineIssueKind, "ahead">

type Item = { line: PacingLine; issue: LineIssue; mark?: LineActionMark | null }

function sumStake(items: Item[], sign: 1 | -1 | 0): number {
  return items.reduce((total, { issue }) => {
    const stake = issue.moneyAtStake ?? 0
    if (sign === 0) return total + Math.abs(stake)
    return sign * stake > 0 ? total + Math.abs(stake) : total
  }, 0)
}

function CounterButton({
  label,
  count,
  money,
  pressed,
  onClick,
  tone,
  icon: Icon,
}: {
  label: string
  count: number
  money: string
  pressed: boolean
  onClick: () => void
  tone?: "attention" | "critical"
  icon: LucideIcon
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-card border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed ? "border-foreground ring-1 ring-foreground" : "border-border",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1 text-xs font-medium",
          tone === "attention" && "text-tone-attention-fg",
          tone === "critical" && "text-tone-critical-fg",
        )}
      >
        <Icon aria-hidden className="h-3.5 w-3.5" />
        {label}
      </span>
      <span className="block text-2xl font-semibold tabular-nums">{count}</span>
      <span className="block text-xs text-muted-foreground">{money}</span>
    </button>
  )
}

/** What to do: the suggestion, then one compact menu (Open line, Plan a scenario, Mark as actioned). */
function WhatToDo({ line, issue, onMark }: { line: PacingLine; issue: LineIssue; onMark?: () => Promise<void> }) {
  const planner = useScenarioPlanner()
  const filters = usePacingFilterStore((s) => s.filters)
  const [marking, setMarking] = useState(false)
  return (
    <div className="flex items-start gap-2">
      <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">{issue.suggestion}</p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="ghost" className="h-9 w-9 shrink-0 p-0" disabled={marking}>
            <MoreHorizontal aria-hidden className="h-4 w-4" />
            <span className="sr-only">Actions for {line.lineItemId}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={pacingHref(lineDeepDiveHref(line), filters)}>Open line</Link>
          </DropdownMenuItem>
          {planner ? (
            <DropdownMenuItem onSelect={() => planner.open(line.mba, { lineItemId: line.lineItemId })}>Plan a scenario</DropdownMenuItem>
          ) : null}
          {onMark ? (
            <DropdownMenuItem
              onSelect={() => {
                setMarking(true)
                void onMark().finally(() => setMarking(false))
              }}
            >
              <CheckCircle2 aria-hidden className="mr-1 h-3 w-3" />
              Mark as actioned
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** Q158: hidden for 3 working days with the name shown. Any staff member can undo. */
function ActionedList({ items, onUndo }: { items: Item[]; onUndo: (id: number) => Promise<void> }) {
  const [busy, setBusy] = useState<number | null>(null)
  if (items.length === 0) return null
  return (
    <details className="rounded-card border border-border bg-card">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold">
        Actioned <span className="font-normal text-muted-foreground">{items.length} hidden for 3 working days</span>
      </summary>
      <ul>
        {items.map(({ line, issue, mark }) => (
          <li key={mark!.id} className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2 text-sm">
            <PaceBadge line={line} />
            <span className="min-w-0 flex-1">
              {line.campaignName} <span className="font-mono text-xs text-muted-foreground">{line.lineItemId}</span>
              <span className="block text-xs text-muted-foreground">
                {issue.what} Actioned by {mark!.actionedByName ?? mark!.actionedBy} on {formatDateShort(mark!.actionedOn)}.
                Back on Today after {formatDateShort(mark!.hiddenUntil)} if it still needs action.
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy === mark!.id}
              onClick={() => {
                setBusy(mark!.id)
                void onUndo(mark!.id).finally(() => setBusy(null))
              }}
            >
              Undo
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}

type CampaignSummary = {
  mba: string
  name: string
  client: string
  lines: PacingLine[]
  fix: number
  watch: number
  onTarget: number
  actioned: number
}

function campaignRank(c: CampaignSummary): number {
  if (c.fix) return 0
  if (c.watch) return 1
  if (c.onTarget) return 2
  if (c.actioned) return 3
  return 4
}

/**
 * One row per campaign in view, so the home page shows every campaign and its
 * state (Luke, 14 Dec): to fix, to watch, on target, actioned, not paced yet.
 * An issue marked as actioned counts as actioned, as on the counters.
 */
function summariseCampaigns(lines: PacingLine[], countTo: string, isMarked: (line: PacingLine, issue: LineIssue) => boolean): CampaignSummary[] {
  const byMba = new Map<string, CampaignSummary>()
  for (const line of lines) {
    const key = line.mba.toLowerCase()
    const entry = byMba.get(key) ?? { mba: line.mba, name: line.campaignName, client: line.client, lines: [], fix: 0, watch: 0, onTarget: 0, actioned: 0 }
    entry.lines.push(line)
    const issue = lineIssue(line, countTo)
    if (issue && isMarked(line, issue)) entry.actioned += 1
    else if (issue?.urgency === "fix") entry.fix += 1
    else if (issue) entry.watch += 1
    else if (line.pace !== "no_data" && isLineInFlight(line, countTo)) entry.onTarget += 1
    byMba.set(key, entry)
  }
  return [...byMba.values()].sort(
    (a, b) => campaignRank(a) - campaignRank(b) || b.fix - a.fix || b.watch - a.watch || a.name.localeCompare(b.name),
  )
}

function CampaignState({ campaign }: { campaign: CampaignSummary }) {
  if (campaign.fix) return <Badge variant="critical" size="sm">{campaign.fix} to fix</Badge>
  if (campaign.watch) return <Badge variant="attention" size="sm">{campaign.watch} to watch</Badge>
  if (campaign.onTarget)
    return (
      <Badge variant="action" size="sm" className="gap-1">
        <CheckCircle2 aria-hidden className="h-3 w-3" />
        On target
      </Badge>
    )
  if (campaign.actioned) return <Badge variant="neutral" size="sm">Actioned</Badge>
  return <Badge variant="neutral" size="sm">Not paced yet</Badge>
}

/** Every campaign in view with its state, on the home page. Open under Mine, folded under All (it can be long). */
function CampaignsInView({ campaigns, mineOn, filters }: { campaigns: CampaignSummary[]; mineOn: boolean; filters: Parameters<typeof pacingHref>[1] }) {
  if (campaigns.length === 0) return null
  const onTarget = campaigns.filter((c) => !c.fix && !c.watch && c.onTarget).length
  const needAction = campaigns.filter((c) => c.fix || c.watch).length
  return (
    <details open={mineOn} className="overflow-hidden rounded-card border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <span className="text-base font-semibold">{mineOn ? "Your campaigns" : "All campaigns"}</span>
        <span className="text-sm text-muted-foreground">
          {campaigns.length} campaigns, {needAction} need action, {onTarget} on target
        </span>
      </summary>
      <div className="overflow-x-auto border-t border-border">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <caption className="sr-only">Every campaign in view with its state, the ones that need action first</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">Campaign</th>
              <th scope="col" className="px-3 py-2 font-medium">State</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Lines</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Spent of booked</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.map((campaign) => (
              <tr key={campaign.mba} className="border-b border-border last:border-b-0 hover:bg-muted/40">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  <Link href={pacingHref(campaignOverviewPath(campaign.mba, undefined, "today"), filters)} className="font-medium underline-offset-4 hover:underline">
                    {campaign.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    <span className="font-mono">{campaign.mba}</span> · {campaign.client}
                  </span>
                </th>
                <td className="px-3 py-2">
                  <CampaignState campaign={campaign} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{campaign.lines.length}</td>
                <td className="px-3 py-2 text-right tabular-nums">{bookedLabel(campaign.lines)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

const COUNTER_LABEL: Record<Exclude<Counter, "all">, string> = {
  on_target: "on target lines",
  behind: "behind",
  over_pacing: "over pacing",
  kpi_off: "KPI off target",
  no_delivery: "no delivery yet",
}

export function TodayClient({ isStaff }: { isStaff: boolean }) {
  const { data, lines, error, retry, clientFilterPending, clientFilterUnresolved } = usePacingLines()
  const filters = usePacingFilterStore((s) => s.filters)
  const [counter, setCounter] = useState<Counter>("all")

  const mine = useMyCampaigns(isStaff)
  const actions = useLineActions(isStaff, data?.asOfDate ?? "")

  const allIssues = useMemo(
    () =>
      lines
        .map((line) => ({ line, issue: lineIssue(line, data?.countToDate ?? "") }))
        .filter((item): item is Item => item.issue != null)
        .sort((a, b) => compareIssues(a.issue, b.issue)),
    [lines, data?.countToDate],
  )
  // Q152 My campaigns, then Q158 marks: a marked issue moves to Actioned until its window ends.
  // In-flight lines that need nobody: the On target counter (Luke, 14 Dec).
  const onTarget = useMemo(() => {
    const countTo = data?.countToDate ?? ""
    // A line with spend but no pacing data has no issue either; it is not on target.
    return lines
      .filter((line) => mine.shows(line.mba) && line.pace !== "no_data" && isLineInFlight(line, countTo) && lineIssue(line, countTo) == null)
      .sort((a, b) => a.campaignName.localeCompare(b.campaignName) || a.lineItemId.localeCompare(b.lineItemId))
  }, [lines, data?.countToDate, mine])
  const campaigns = useMemo(
    () =>
      summariseCampaigns(
        lines.filter((line) => mine.shows(line.mba)),
        data?.countToDate ?? "",
        (line, issue) => markFor(actions.marks, line, issue.kind, data?.asOfDate ?? "") != null,
      ),
    [lines, data?.countToDate, data?.asOfDate, mine, actions.marks],
  )
  const { items, actioned, openEverywhere } = useMemo(() => {
    const viewDay = data?.asOfDate ?? ""
    const scoped = allIssues
      .filter((item) => mine.shows(item.line.mba))
      .map((item): Item => ({ ...item, mark: markFor(actions.marks, item.line, item.issue.kind, viewDay) }))
    const openEverywhere = allIssues.filter((item) => !markFor(actions.marks, item.line, item.issue.kind, viewDay)).length
    return { items: scoped.filter((item) => !item.mark), actioned: scoped.filter((item) => item.mark), openEverywhere }
  }, [allIssues, actions.marks, data?.asOfDate, mine])
  const byKind = (kind: LineIssueKind) => items.filter((item) => item.issue.kind === kind)

  if (error) return <ErrorState title="Pacing lines did not load" message={error} onRetry={retry} />
  if (!data || clientFilterPending || !mine.ready) return <LoadingState rows={6} />
  if (clientFilterUnresolved) return <PacingClientFilterUnavailable />

  const asOf = data.countToDate
  // A mark starts on Melbourne today, so it is offered only when viewing today.
  const canMark = actions.ready && data.asOfDate === getMelbourneTodayISO()
  const behind = byKind("behind")
  const over = byKind("over_pacing")
  const kpiOff = byKind("kpi_off")
  const noDelivery = byKind("no_delivery")
  const kpiNames = [...new Set(kpiOff.flatMap(({ line }) => line.kpis.filter((k) => k.status === "off-target").map((k) => k.label)))]

  const showingOnTarget = counter === "on_target"
  const shown: Array<{ line: PacingLine; issue: LineIssue | null }> = showingOnTarget
    ? onTarget.map((line) => ({ line, issue: null }))
    : counter === "all"
      ? items
      : items.filter((item) => item.issue.kind === counter)
  const toRows = (list: Array<{ line: PacingLine; issue: LineIssue | null }>): LineTableRow[] =>
    list.map(({ line, issue }) => ({ line, issue, href: pacingHref(campaignOverviewPath(line.mba, line.lineItemId, "today"), filters) }))
  const byChannel = CHANNEL_ORDER.map((channel) => {
    const list = shown.filter((item) => item.line.channel === channel)
    return { channel, list, fixCount: list.filter((item) => item.issue?.urgency === "fix").length }
  }).filter((group) => group.list.length > 0)
  const toggle = (next: Counter) => setCounter((current) => (current === next ? "all" : next))
  const todo = ({ line, issue }: LineTableRow) =>
    issue ? (
      <WhatToDo line={line} issue={issue} onMark={canMark ? () => actions.mark(line, issue.kind) : undefined} />
    ) : (
      <span className="text-sm text-muted-foreground">Nothing to do</span>
    )
  const stakeLabel = (list: Item[]) => `${formatWholeMoney(sumStake(list, 0))} at stake`
  const bookedOnTarget = onTarget.reduce((total, line) => total + (line.verificationOnly ? 0 : line.budget), 0)

  return (
    <div className="space-y-4">
      {actions.error ? (
        <p role="alert" className="text-sm text-tone-critical-fg">
          {actions.error}
        </p>
      ) : null}

      {/* Top option 2: the counters are the status filter. */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <CounterButton icon={CircleDot} label="All that need action" count={items.length} money={stakeLabel(items)} pressed={counter === "all"} onClick={() => setCounter("all")} />
        <CounterButton icon={ArrowDown} label="Behind" tone="attention" count={behind.length} money={`${formatWholeMoney(sumStake(behind, -1))} short by finish`} pressed={counter === "behind"} onClick={() => toggle("behind")} />
        <CounterButton icon={TriangleAlert} label="Over pacing" tone="critical" count={over.length} money={`${formatWholeMoney(sumStake(over, 1))} over by finish`} pressed={counter === "over_pacing"} onClick={() => toggle("over_pacing")} />
        <CounterButton icon={XCircle} label="KPI off target" tone="critical" count={kpiOff.length} money={kpiNames.length ? kpiNames.join(" and ") : "None"} pressed={counter === "kpi_off"} onClick={() => toggle("kpi_off")} />
        <CounterButton icon={CircleSlash} label="No delivery yet" tone="critical" count={noDelivery.length} money={`${formatWholeMoney(sumStake(noDelivery, -1))} booked`} pressed={counter === "no_delivery"} onClick={() => toggle("no_delivery")} />
        <CounterButton icon={CheckCircle2} label="On target" count={onTarget.length} money={`${formatWholeMoney(bookedOnTarget)} booked`} pressed={showingOnTarget} onClick={() => toggle("on_target")} />
      </div>

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {counter === "all" ? null : (
          <>
            <span className="font-medium">Showing {COUNTER_LABEL[counter]} only.</span>
            <button type="button" className="underline underline-offset-4" onClick={() => setCounter("all")}>
              Show all that need action
            </button>
          </>
        )}
        <span className="text-xs text-muted-foreground">{adminCountToLabel(data.asOfDate, data.countToDate)}</span>
        {mine.on ? (
          <span className="text-xs text-muted-foreground">
            Campaigns for your clients. {openEverywhere} lines need action across all campaigns.
          </span>
        ) : null}
        <Link href={pacingHref("/pacing/campaigns", filters)} className="text-xs underline underline-offset-4">
          {mine.on ? "See all your campaigns" : "See every campaign"}
        </Link>
      </p>

      {counter === "all" ? <CampaignsInView campaigns={campaigns} mineOn={mine.on} filters={filters} /> : null}

      {items.length === 0 && !showingOnTarget ? (
        pacingFiltersActive(filters) && lines.length === 0 ? (
          <PacingFilterEmptyState />
        ) : (
          <div className="space-y-2 rounded-card border border-border bg-card p-4">
            <Badge variant="action" size="sm" className="gap-1">
              <CheckCircle2 aria-hidden className="h-3 w-3" />
              Nothing needs action
            </Badge>
            <p className="text-sm">
              {actioned.length
                ? `Nothing else needs action. ${actioned.length} marked as actioned are below.`
                : `All ${onTarget.length} live lines in view are on track and on target.`}
            </p>
            <Link href={pacingHref("/pacing/channels", filters)} className="text-sm underline underline-offset-4">
              See every line by channel
            </Link>
          </div>
        )
      ) : (
        <>
          {byChannel.length === 0 && showingOnTarget && pacingFiltersActive(filters) && lines.length === 0 ? (
            <PacingFilterEmptyState />
          ) : byChannel.length === 0 ? (
            <EmptyState
              title="Nothing here"
              message={showingOnTarget ? "No live line in this view is on target yet." : "No line in this view needs this kind of action."}
            />
          ) : null}
          {/* Grouped by channel in the organisation's order; fix first, then most money at stake, inside each. */}
          {byChannel.map(({ channel, list, fixCount }) => (
            <LineTableCard
              key={channel}
              id={`today-${channel}`}
              title={CHANNEL_LABEL[channel]}
              count={
                showingOnTarget
                  ? `${list.length} on target`
                  : [fixCount ? `${fixCount} to fix` : "", list.length > fixCount ? `${list.length - fixCount} to watch` : ""].filter(Boolean).join(", ")
              }
              right={showingOnTarget ? undefined : stakeLabel(list as Item[])}
            >
              <LineTable
                rows={toRows(list)}
                asOf={asOf}
                variant="today"
                tint={false}
                caption={
                  showingOnTarget
                    ? `${CHANNEL_LABEL[channel]} lines on target`
                    : `${CHANNEL_LABEL[channel]} lines that need action, fix first then most money at stake`
                }
                todo={todo}
              />
            </LineTableCard>
          ))}
        </>
      )}
      <ActionedList items={actioned} onUndo={actions.undo} />
    </div>
  )
}
