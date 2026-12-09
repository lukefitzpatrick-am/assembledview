"use client"

import { useMemo, useState } from "react"
import { CircleDot } from "lucide-react"
import { segmentChipClass } from "@/components/layout/navChip"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { PacingClientFilterUnavailable, PacingFilterEmptyState } from "@/components/pacing/PacingFilterResultMeta"
import { CHANNEL_LABEL } from "@/components/pacing/lines/LineParts"
import { FixPill, LineTable, LineTableCard, bookedLabel, type LineTableRow } from "@/components/pacing/lines/LineTable"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import { campaignOverviewPath } from "@/lib/pacing/lines/campaignOverview"
import { compareIssues, lineIssue } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { pacingHref } from "@/lib/pacing/pacingHref"
import { pacingFiltersActive } from "@/lib/pacing/usePacingClientIdToNameMap"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { cn } from "@/lib/utils"

const ORDER = Object.keys(CHANNEL_LABEL) as PacingLine["channel"][]

/** Lines that need action first (fix, then most money), then by campaign. */
function byNeed(a: LineTableRow, b: LineTableRow): number {
  if (a.issue && b.issue) return compareIssues(a.issue, b.issue)
  if (a.issue || b.issue) return a.issue ? -1 : 1
  return a.line.campaignName.localeCompare(b.line.campaignName) || a.line.lineItemId.localeCompare(b.line.lineItemId)
}

/** Top option 4's view (Q182): every channel's table at once, stacked. */
export function ChannelsClient({ isStaff }: { isStaff: boolean }) {
  const { data, lines, error, retry, clientFilterPending, clientFilterUnresolved } = usePacingLines()
  const filters = usePacingFilterStore((s) => s.filters)
  const mine = useMyCampaigns(isStaff)
  const [needOnly, setNeedOnly] = useState(false)
  const countTo = data?.countToDate ?? ""

  const channels = useMemo(() => {
    const rows = lines
      .filter((line) => mine.shows(line.mba))
      .map(
        (line): LineTableRow => ({
          line,
          issue: lineIssue(line, countTo),
          href: pacingHref(campaignOverviewPath(line.mba, line.lineItemId, "channels"), filters),
        }),
      )
    return ORDER.map((channel) => {
      const all = rows.filter((row) => row.line.channel === channel).sort(byNeed)
      return { channel, all, toFix: all.filter((row) => row.issue?.urgency === "fix").length, needing: all.filter((row) => row.issue) }
    }).filter((group) => group.all.length > 0)
  }, [lines, mine, countTo, filters])

  if (error) return <ErrorState title="Pacing lines did not load" message={error} onRetry={retry} />
  if (!data || clientFilterPending) return <LoadingState rows={8} />
  if (clientFilterUnresolved) return <PacingClientFilterUnavailable />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Jump to a channel" className="flex flex-wrap gap-2">
          {channels.map(({ channel, all, needing }) => (
            <a key={channel} href={`#channel-${channel}`} className={cn("inline-flex min-h-9 items-center gap-1.5 border border-border", segmentChipClass(false))}>
              {CHANNEL_LABEL[channel]}
              <span className="tabular-nums text-muted-foreground">{needOnly ? needing.length : all.length}</span>
            </a>
          ))}
        </nav>
        <p className="text-xs text-muted-foreground">{adminCountToLabel(data.asOfDate, data.countToDate)}</p>
        <button
          type="button"
          aria-pressed={needOnly}
          onClick={() => setNeedOnly((on) => !on)}
          className={cn("ml-auto inline-flex min-h-9 items-center gap-1.5 border border-border", segmentChipClass(needOnly))}
        >
          <CircleDot aria-hidden className="h-4 w-4" />
          Only lines that need action
        </button>
      </div>

      {data.lines.length === 0 ? (
        <EmptyState title="No live lines" message="No line is live on a published plan for this date." />
      ) : pacingFiltersActive(filters) && lines.length === 0 ? (
        <PacingFilterEmptyState />
      ) : channels.length === 0 ? (
        <EmptyState
          title="None of your campaigns is live"
          message="No campaign you follow or own has a live line for this date. Choose All in the top bar to see every line."
        />
      ) : (
        channels.map(({ channel, all, toFix, needing }) => {
          const rows = needOnly ? needing : all
          return (
            <LineTableCard
              key={channel}
              id={`channel-${channel}`}
              title={CHANNEL_LABEL[channel]}
              count={`${all.length} ${all.length === 1 ? "line" : "lines"}`}
              pill={<FixPill toFix={toFix} />}
              right={bookedLabel(all.map((row) => row.line))}
            >
              {rows.length ? (
                <LineTable rows={rows} asOf={countTo} variant="channel" caption={`${CHANNEL_LABEL[channel]} lines against plan and KPIs`} />
              ) : (
                <p className="px-4 py-3 text-sm text-muted-foreground">No {CHANNEL_LABEL[channel].toLowerCase()} line needs action.</p>
              )}
            </LineTableCard>
          )
        })
      )}
      <p className="text-xs text-muted-foreground">
        Pacing bar: the track is the booked total, the bar is delivered to date, the black tick is expected by the last
        counted day, and the light green zone is 90 to 110% of expected. Click a line to see its whole campaign.
      </p>
    </div>
  )
}
