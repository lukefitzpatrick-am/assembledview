"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { CheckCircle2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { PacingClientFilterUnavailable, PacingFilterEmptyState } from "@/components/pacing/PacingFilterResultMeta"
import { CHANNEL_LABEL, FixedCostFromNote, KpiChips, LineActions, PaceBadge, PacingBullet } from "@/components/pacing/lines/LineParts"
import { MyCampaignsToggle } from "@/components/pacing/lines/MyCampaignsToggle"
import { useLineActions } from "@/components/pacing/lines/useLineActions"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"
import { markFor, type LineActionMark } from "@/lib/pacing/lines/lineActions"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { lineDaysLeft } from "@/lib/pacing/channel/lineCardPace"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import { compareIssues, kpiChipsForLine, lineIssue, type LineIssue, type LineIssueKind } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { pacingFiltersActive } from "@/lib/pacing/usePacingClientIdToNameMap"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { clientFeatureOn } from "@/lib/features/client"
import { cn } from "@/lib/utils"

type Counter = "all" | Exclude<LineIssueKind, "ahead"> | "unmatched"

type Item = { line: PacingLine; issue: LineIssue; mark?: LineActionMark | null }

/** Admin only, and only while the unmapped delivery switch is on (404 otherwise). */
function useUnmatched(enabled: boolean): UnmappedDeliveryRow[] {
  const [rows, setRows] = useState<UnmappedDeliveryRow[]>([])
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    fetch("/api/admin/unmapped-delivery", { credentials: "include" })
      .then(async (r) => (r.ok ? ((await r.json()) as { rows: UnmappedDeliveryRow[] }).rows : []))
      .then((next) => {
        if (!cancelled) setRows(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled])
  return rows
}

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
}: {
  label: string
  count: number
  money: string
  pressed: boolean
  onClick: () => void
  tone?: "attention" | "critical"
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
          "block text-xs font-medium",
          tone === "attention" && "text-tone-attention-fg",
          tone === "critical" && "text-tone-critical-fg",
        )}
      >
        {label}
      </span>
      <span className="block text-2xl font-semibold tabular-nums">{count}</span>
      <span className="block text-xs text-muted-foreground">{money}</span>
    </button>
  )
}

function IssueRow({ line, issue, asOf, onMark }: Item & { asOf: string; onMark?: () => Promise<void> }) {
  const [marking, setMarking] = useState(false)
  const stake = issue.moneyAtStake
  const daysLeft = lineDaysLeft(line.lineStart, line.lineEnd, asOf)
  return (
    <li className="grid gap-3 border-b border-border p-4 last:border-b-0 md:grid-cols-[9rem_minmax(0,1fr)_15rem_minmax(0,16rem)]">
      <div className="space-y-1">
        <PaceBadge line={line} />
        {stake ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatWholeMoney(Math.abs(stake))} {stake < 0 ? "short" : "over"} at finish
          </p>
        ) : null}
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-semibold leading-snug">
          {line.campaignName} <span className="font-mono text-xs font-normal text-muted-foreground">{line.lineItemId}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {line.client} · {CHANNEL_LABEL[line.channel]}
          {line.platform ? ` · ${line.platform}` : ""}
          {line.buyType ? ` · ${line.buyType}` : ""}
        </p>
        <p className="text-sm">{issue.what}</p>
        <FixedCostFromNote line={line} />
      </div>
      <div className="space-y-1.5">
        <PacingBullet line={line} width={240} />
        <p className="flex justify-between text-xs tabular-nums">
          <span>{line.spend > 0 || line.verificationOnly ? `${Math.round(line.linePct)}% of expected` : "Nothing delivered"}</span>
          <span className="text-muted-foreground">{daysLeft} days left</span>
        </p>
        <KpiChips kpis={kpiChipsForLine(line)} />
      </div>
      <div className="space-y-2">
        <p className="text-sm">
          <span className="text-muted-foreground">Suggested:</span> <b>{issue.suggestion}</b>
        </p>
        <LineActions line={line} />
        {onMark ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={marking}
            onClick={() => {
              setMarking(true)
              void onMark().finally(() => setMarking(false))
            }}
          >
            <CheckCircle2 aria-hidden className="mr-1 h-3 w-3" />
            Mark as actioned
          </Button>
        ) : null}
      </div>
    </li>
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

function UnmatchedRow({ row }: { row: UnmappedDeliveryRow }) {
  return (
    <li className="grid gap-3 border-b border-border p-4 last:border-b-0 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,16rem)]">
      <div className="space-y-1">
        <Badge variant="neutral" size="sm" className="border border-dashed border-border">
          Not on a line
        </Badge>
        <p className="text-xs text-muted-foreground tabular-nums">{formatWholeMoney(row.spend)} unmatched</p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="font-semibold leading-snug">{row.campaignName || row.name}</p>
        <p className="text-xs text-muted-foreground">
          {row.channel} · {row.name}
        </p>
        <p className="text-sm">
          Spend with no line id in the platform name. This spend is missing from the line&apos;s pacing until it is matched.
          {row.suggestion.lineItemId ? (
            <>
              {" "}
              It looks like <span className="font-mono">{row.suggestion.lineItemId}</span>.
            </>
          ) : null}
        </p>
      </div>
      <div className="space-y-2">
        <p className="text-sm">
          <span className="text-muted-foreground">Suggested:</span> <b>{row.suggestion.action}</b>
        </p>
        <Button asChild size="sm" variant="outline">
          <Link href="/pacing/data-issues">Open Data issues</Link>
        </Button>
      </div>
    </li>
  )
}

export function TodayClient({ isStaff }: { isStaff: boolean }) {
  const { data, lines, error, retry, clientFilterPending, clientFilterUnresolved } = usePacingLines()
  const filters = usePacingFilterStore((s) => s.filters)
  const [counter, setCounter] = useState<Counter>("all")
  const unmatchedAll = useUnmatched(isStaff && clientFeatureOn("unmapped_delivery"))
  // Unmatched spend has no client yet, so a client filter hides it.
  const unmatched = filters.client_ids.length > 0 ? [] : unmatchedAll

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
  if (!data || clientFilterPending) return <LoadingState rows={6} />
  if (clientFilterUnresolved) return <PacingClientFilterUnavailable />

  const asOf = data.countToDate
  // A mark starts on Melbourne today, so it is offered only when viewing today.
  const canMark = actions.ready && data.asOfDate === getMelbourneTodayISO()
  const behind = byKind("behind")
  const over = byKind("over_pacing")
  const kpiOff = byKind("kpi_off")
  const noDelivery = byKind("no_delivery")
  const kpiNames = [...new Set(kpiOff.flatMap(({ line }) => line.kpis.filter((k) => k.status === "off-target").map((k) => k.label)))]
  const unmatchedSpend = unmatched.reduce((total, row) => total + row.spend, 0)

  const shown =
    counter === "all" ? items : counter === "unmatched" ? [] : items.filter((item) => item.issue.kind === counter)
  const fix = shown.filter((item) => item.issue.urgency === "fix")
  const watch = shown.filter((item) => item.issue.urgency === "watch")
  const showUnmatched = counter === "all" || counter === "unmatched"
  const total = items.length + unmatched.length
  const toggle = (next: Counter) => setCounter((current) => (current === next ? "all" : next))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">{adminCountToLabel(data.asOfDate, data.countToDate)}</p>
        {mine.available ? <MyCampaignsToggle on={mine.on} count={mine.count} onChange={mine.set} /> : null}
        {mine.on ? (
          <p className="text-xs text-muted-foreground">
            Campaigns you follow or own. {openEverywhere} lines need action across all campaigns.
          </p>
        ) : null}
      </div>
      {actions.error ? (
        <p role="alert" className="text-sm text-tone-critical-fg">
          {actions.error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <CounterButton label="All that need action" count={total} money={`${formatWholeMoney(sumStake(items, 0))} at stake`} pressed={counter === "all"} onClick={() => setCounter("all")} />
        <CounterButton label="Behind" tone="attention" count={behind.length} money={`${formatWholeMoney(sumStake(behind, -1))} short by finish`} pressed={counter === "behind"} onClick={() => toggle("behind")} />
        <CounterButton label="Over pacing" tone="critical" count={over.length} money={`${formatWholeMoney(sumStake(over, 1))} over by finish`} pressed={counter === "over_pacing"} onClick={() => toggle("over_pacing")} />
        <CounterButton label="KPI off target" tone="critical" count={kpiOff.length} money={kpiNames.length ? kpiNames.join(" and ") : "None"} pressed={counter === "kpi_off"} onClick={() => toggle("kpi_off")} />
        {isStaff ? (
          <CounterButton label="Delivery not on a line" tone="critical" count={unmatched.length} money={`${formatWholeMoney(unmatchedSpend)} unmatched spend`} pressed={counter === "unmatched"} onClick={() => toggle("unmatched")} />
        ) : null}
        <CounterButton label="No delivery yet" tone="critical" count={noDelivery.length} money={`${formatWholeMoney(sumStake(noDelivery, -1))} booked`} pressed={counter === "no_delivery"} onClick={() => toggle("no_delivery")} />
      </div>

      {total === 0 ? (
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
                : `All ${lines.filter((line) => mine.shows(line.mba)).length} lines in view are on track and on target.`}
            </p>
            <Link href="/pacing/lines" className="text-sm underline underline-offset-4">
              See all live lines
            </Link>
          </div>
        )
      ) : (
        <>
          <section aria-labelledby="today-fix" className="space-y-2">
            <h2 id="today-fix" className="text-base font-semibold">
              Fix today <span className="text-sm font-normal text-muted-foreground">Most money at stake first. {fix.length + (showUnmatched ? unmatched.length : 0)} items.</span>
            </h2>
            {fix.length === 0 && !(showUnmatched && unmatched.length) ? (
              <EmptyState title="Nothing to fix today" message="No line in this view is behind, over pacing or without delivery." />
            ) : (
              <ul className="rounded-card border border-border bg-card">
                {fix.map((item) => (
                  <IssueRow
                    key={`${item.line.channel}:${item.line.lineItemId}`}
                    {...item}
                    asOf={asOf}
                    onMark={canMark ? () => actions.mark(item.line, item.issue.kind) : undefined}
                  />
                ))}
                {showUnmatched ? unmatched.map((row) => <UnmatchedRow key={`${row.channel}:${row.platformEntityId}`} row={row} />) : null}
              </ul>
            )}
          </section>
          {watch.length > 0 ? (
            <section aria-labelledby="today-watch" className="space-y-2">
              <h2 id="today-watch" className="text-base font-semibold">
                Watch this week <span className="text-sm font-normal text-muted-foreground">Close to a limit or a KPI off target. {watch.length} items.</span>
              </h2>
              <ul className="rounded-card border border-border bg-card">
                {watch.map((item) => (
                  <IssueRow
                    key={`${item.line.channel}:${item.line.lineItemId}`}
                    {...item}
                    asOf={asOf}
                    onMark={canMark ? () => actions.mark(item.line, item.issue.kind) : undefined}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
      <ActionedList items={actioned} onUndo={actions.undo} />
    </div>
  )
}
