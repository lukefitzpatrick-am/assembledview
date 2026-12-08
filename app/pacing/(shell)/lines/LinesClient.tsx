"use client"

import { useId, useMemo, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import {
  PacingClientFilterUnavailable,
  PacingFilterCount,
  PacingFilterEmptyState,
} from "@/components/pacing/PacingFilterResultMeta"
import {
  CHANNEL_LABEL,
  FixedCostFromNote,
  KpiChips,
  LineActions,
  PaceBadge,
  PacingBullet,
  PlatformLevelsTable,
  RecentDailySparkline,
} from "@/components/pacing/lines/LineParts"
import { MyCampaignsToggle } from "@/components/pacing/lines/MyCampaignsToggle"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import { downloadLineCardCsv } from "@/lib/pacing/channel/lineCardCsv"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { lineDaysLeft } from "@/lib/pacing/channel/lineCardPace"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import {
  isLineInFlight,
  kpiChipsForLine,
  lineIssue,
} from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { pacingFiltersActive } from "@/lib/pacing/usePacingClientIdToNameMap"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"

type Group = {
  mba: string
  client: string
  campaignName: string
  lines: PacingLine[]
  worst: PacingLine
  needAction: number
}

/** Worst first. A campaign shows its worst line's status (design guide section 5). */
const SEVERITY: Record<PacingLine["pace"], number> = {
  no_data: 4,
  over_pacing: 3,
  behind: 2,
  ahead: 1,
  on_track: 0,
}

function severity(line: PacingLine, asOf: string): number {
  return isLineInFlight(line, asOf) ? SEVERITY[line.pace] : -1
}

function groupByCampaign(lines: PacingLine[], asOf: string): Group[] {
  const groups = new Map<string, Group>()
  for (const line of lines) {
    const key = line.mba.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = {
        mba: line.mba,
        client: line.client,
        campaignName: line.campaignName,
        lines: [],
        worst: line,
        needAction: 0,
      }
      groups.set(key, group)
    }
    group.lines.push(line)
    if (severity(line, asOf) > severity(group.worst, asOf)) group.worst = line
    if (lineIssue(line, asOf)) group.needAction += 1
  }
  for (const group of groups.values())
    group.lines.sort((a, b) => severity(b, asOf) - severity(a, asOf))
  return [...groups.values()].sort(
    (a, b) => b.needAction - a.needAction || a.client.localeCompare(b.client),
  )
}

function LineRow({ line, asOf }: { line: PacingLine; asOf: string }) {
  const daysLeft = lineDaysLeft(line.lineStart, line.lineEnd, asOf)
  const [levelsOpen, setLevelsOpen] = useState(false)
  const levelsId = `levels-${useId()}`
  const LevelsIcon = levelsOpen ? ChevronDown : ChevronRight
  return (
    <>
      <tr className="border-t border-border align-top">
        <th
          scope="row"
          className="sticky left-0 z-[1] bg-card px-3 py-2 text-left font-normal"
        >
          <span className="block text-sm font-medium">
            {line.platform || CHANNEL_LABEL[line.channel]}
          </span>
          <span className="block font-mono text-xs text-muted-foreground">
            {line.lineItemId}
          </span>
          <span className="block text-xs text-muted-foreground">
            {CHANNEL_LABEL[line.channel]}
            {line.buyType ? ` · ${line.buyType}` : ""}
            {line.spendMode === "estimated"
              ? " · Estimated from plan rate"
              : ""}
          </span>
          {line.ended ? (
            <span className="block text-xs text-muted-foreground">Ended</span>
          ) : null}
          <FixedCostFromNote line={line} />
          {line.levels?.length ? (
            <button
              type="button"
              aria-expanded={levelsOpen}
              aria-controls={levelsId}
              onClick={() => setLevelsOpen((open) => !open)}
              className="mt-1 inline-flex min-h-9 items-center gap-1 text-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LevelsIcon aria-hidden className="h-3 w-3" />
              <span className="sr-only">
                {levelsOpen ? "Hide" : "Show"} for {line.lineItemId}:{" "}
              </span>
              {line.levels.length} platform{" "}
              {line.levels.length === 1 ? "campaign" : "campaigns"}
            </button>
          ) : null}
        </th>
        <td className="px-3 py-2">
          <PaceBadge line={line} />
        </td>
        <td className="px-3 py-2">
          <PacingBullet line={line} />
          <span className="text-xs tabular-nums">
            {line.spend > 0 || line.verificationOnly
              ? `${Math.round(line.linePct)}% of expected`
              : "Nothing delivered"}
          </span>
        </td>
        <td className="px-3 py-2 text-right text-sm tabular-nums">
          {line.verificationOnly
            ? "Counts only"
            : `${formatWholeMoney(line.spend)} of ${formatWholeMoney(line.budget)}`}
        </td>
        <td className="px-3 py-2">
          <KpiChips kpis={kpiChipsForLine(line)} />
        </td>
        <td className="hidden px-3 py-2 text-right text-sm tabular-nums xl:table-cell">
          <RecentDailySparkline line={line} />
          {line.verificationOnly ? (
            line.recentDaily ? null : "—"
          ) : (
            <>
              {formatWholeMoney(line.yesterday)}
              <span className="block text-xs text-muted-foreground">
                plan {formatWholeMoney(line.perDayPlan)} a day
              </span>
            </>
          )}
        </td>
        <td className="px-3 py-2 text-right text-sm tabular-nums">
          {daysLeft}
        </td>
        <td className="hidden px-3 py-2 text-right text-sm tabular-nums xl:table-cell">
          {!line.verificationOnly &&
          line.perDayLeft != null &&
          line.perDayLeft > 0
            ? formatWholeMoney(line.perDayLeft)
            : "—"}
        </td>
        <td className="px-3 py-2">
          <LineActions line={line} />
        </td>
      </tr>
      {levelsOpen ? (
        <tr id={levelsId} className="bg-muted/20">
          <td colSpan={9} className="px-3 pb-3">
            <PlatformLevelsTable line={line} />
          </td>
        </tr>
      ) : null}
    </>
  )
}

function CampaignGroup({
  group,
  asOf,
  open,
  onToggle,
}: {
  group: Group
  asOf: string
  open: boolean
  onToggle: () => void
}) {
  const Icon = open ? ChevronDown : ChevronRight
  return (
    <tbody>
      <tr className="border-t-2 border-border bg-muted/40">
        <th
          scope="rowgroup"
          colSpan={9}
          className="px-3 py-2 text-left font-normal"
        >
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex min-h-9 w-full flex-wrap items-center gap-x-3 gap-y-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon aria-hidden className="h-4 w-4 shrink-0" />
            <span className="font-semibold">{group.campaignName}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {group.mba}
            </span>
            <span className="text-xs text-muted-foreground">
              {group.client}
            </span>
            <PaceBadge line={group.worst} />
            <span className="text-xs text-muted-foreground">
              {group.lines.length} {group.lines.length === 1 ? "line" : "lines"}
              {group.needAction ? `, ${group.needAction} need action` : ""}
            </span>
          </button>
        </th>
      </tr>
      {open
        ? group.lines.map((line) => (
            <LineRow
              key={`${line.channel}:${line.lineItemId}`}
              line={line}
              asOf={asOf}
            />
          ))
        : null}
    </tbody>
  )
}

export function LinesClient({ isStaff }: { isStaff: boolean }) {
  const {
    data,
    lines,
    error,
    retry,
    clientFilterPending,
    clientFilterUnresolved,
  } = usePacingLines()
  const filters = usePacingFilterStore((s) => s.filters)
  const mine = useMyCampaigns(isStaff)
  const shown = useMemo(
    () => lines.filter((line) => mine.shows(line.mba)),
    [lines, mine],
  )
  const groups = useMemo(
    () => groupByCampaign(shown, data?.countToDate ?? ""),
    [shown, data?.countToDate],
  )
  // Groups with something to act on start open; the choice sticks for this visit.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  if (error)
    return (
      <ErrorState
        title="Pacing lines did not load"
        message={error}
        onRetry={retry}
      />
    )
  if (!data || clientFilterPending) return <LoadingState rows={8} />
  if (clientFilterUnresolved) return <PacingClientFilterUnavailable />

  const filtersOn = pacingFiltersActive(filters)
  const asOf = data.countToDate

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">
          {adminCountToLabel(data.asOfDate, data.countToDate)}
        </p>
        {mine.available ? (
          <MyCampaignsToggle
            on={mine.on}
            count={mine.count}
            onChange={mine.set}
          />
        ) : null}
        {filtersOn || mine.on ? (
          <PacingFilterCount shown={shown.length} total={data.lines.length} />
        ) : null}
        {shown.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => downloadLineCardCsv(shown, asOf, "lines")}
          >
            Download CSV
          </Button>
        ) : null}
      </div>
      {data.lines.length === 0 ? (
        <EmptyState
          title="No live lines"
          message="No line is live on a published plan for this date."
        />
      ) : filtersOn && lines.length === 0 ? (
        <PacingFilterEmptyState />
      ) : shown.length === 0 ? (
        <EmptyState
          title="None of your campaigns is live"
          message="No campaign you follow or own has a live line for this date. Choose All campaigns to see every line."
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border bg-card">
          <table className="w-full min-w-[960px] border-collapse text-sm">
            <caption className="sr-only">
              Every live line, grouped by campaign, against its plan and KPIs
            </caption>
            <thead className="sticky top-0 z-[2] bg-card text-xs text-muted-foreground">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 bg-card px-3 py-2 text-left font-medium"
                >
                  Line
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Delivered against expected
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Spent of booked
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  KPIs against target
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-2 text-right font-medium xl:table-cell"
                >
                  Last 14 days and yesterday
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Days left
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-2 text-right font-medium xl:table-cell"
                >
                  Needed a day
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            {groups.map((group) => {
              const key = group.mba.toLowerCase()
              const open = toggled[key] ?? group.needAction > 0
              return (
                <CampaignGroup
                  key={key}
                  group={group}
                  asOf={asOf}
                  open={open}
                  onToggle={() =>
                    setToggled((current) => ({ ...current, [key]: !open }))
                  }
                />
              )
            })}
          </table>
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            Pacing bar: the track is the booked total, the bar is delivered to
            date, the black tick is expected by the last counted day, and the
            light green zone is 90 to 110% of expected.
          </p>
        </div>
      )}
    </div>
  )
}
