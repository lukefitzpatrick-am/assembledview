"use client"

import Link from "next/link"
import { useMemo } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { AvaPacingCommentaryAction } from "@/components/ava/AvaSkillActionSets"
import { PaceBadge } from "@/components/pacing/lines/LineParts"
import { LineTable, LineTableCard, lineName, type LineTableRow } from "@/components/pacing/lines/LineTable"
import { useCampaignDaily } from "@/components/pacing/lines/useCampaignDaily"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import { useScenarioPlanner } from "@/components/pacing/scenario/ScenarioPlannerContext"
import { formatDateShort } from "@/lib/format/date"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { campaignChartSeries, campaignOverviewSummary, type OverviewFrom } from "@/lib/pacing/lines/campaignOverview"
import { lineChartSeries, lineDailyMatchesCard, lineDays, lineDeepDiveHref, type LineChartPoint } from "@/lib/pacing/lines/lineDeepDive"
import { lineIssue } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { pacingHref } from "@/lib/pacing/pacingHref"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { cn } from "@/lib/utils"

const CHART: ChartConfig = {
  expected: { label: "Plan", color: "hsl(var(--muted-foreground))" },
  delivered: { label: "Delivered", color: "hsl(var(--foreground))" },
  projected: { label: "At this pace", color: "var(--tone-critical)" },
}

const BACK: Record<OverviewFrom, { href: string; label: string }> = {
  today: { href: "/pacing/today", label: "Back to Today" },
  channels: { href: "/pacing/channels", label: "Back to By channel" },
}

/** Worst first, the same order the All lines grid uses for a campaign's status. */
const SEVERITY: Record<PacingLine["pace"], number> = { no_data: 4, over_pacing: 3, behind: 2, ahead: 1, on_track: 0 }

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "critical" }) {
  return (
    <div className="rounded-card border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tabular-nums", tone === "critical" && "text-tone-critical-fg")}>{value}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  )
}

/**
 * Q184: the whole campaign's pacing on its own page, opened by clicking a
 * line on Today or By channel. Tiles, the campaign against plan, what to do
 * in order, then every line with the clicked one marked. Reads every live
 * line of the campaign, not only those the top bar's filters leave in view.
 */
export function CampaignOverviewClient() {
  const params = useParams<{ mba: string }>()
  const search = useSearchParams()
  const mba = decodeURIComponent(params.mba ?? "").trim().toLowerCase()
  const highlight = search.get("line") ?? undefined
  const from = search.get("from") === "channels" ? "channels" : "today"
  const filters = usePacingFilterStore((s) => s.filters)
  const planner = useScenarioPlanner()
  const { data, error, retry } = usePacingLines()
  const countTo = data?.countToDate ?? ""

  const lines = useMemo(() => (data?.lines ?? []).filter((line) => line.mba.toLowerCase() === mba), [data, mba])
  const daily = useCampaignDaily(lines.length ? lines[0]!.mba : null, filters.as_of_date)
  const summary = useMemo(() => campaignOverviewSummary(lines, countTo), [lines, countTo])
  const points = useMemo(() => {
    // Draw delivered day by day only from lines whose daily rows add up to the card.
    const byLine = daily.payload ? new Map<string, LineChartPoint[]>() : null
    if (daily.payload && byLine) {
      for (const line of lines) {
        if (!line.verificationOnly && lineDailyMatchesCard(line)) {
          byLine.set(line.lineItemId.toLowerCase(), lineChartSeries(line, lineDays(daily.payload.daily.table, line.lineItemId), countTo, true))
        }
      }
    }
    return campaignChartSeries(lines, countTo, byLine).map((p) => ({ ...p, label: formatDateShort(p.date) }))
  }, [lines, daily.payload, countTo])

  const back = (
    <Link href={pacingHref(BACK[from].href, filters)} className="inline-flex items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
      <ChevronLeft aria-hidden className="h-4 w-4" />
      {BACK[from].label}
    </Link>
  )

  if (error) return <ErrorState title="Pacing lines did not load" message={error} onRetry={retry} />
  if (!data) return <LoadingState rows={6} />
  if (lines.length === 0)
    return (
      <div className="space-y-3">
        {back}
        <EmptyState title="Campaign not live" message="This campaign has no live line on a published plan for the chosen date, or you cannot see its client." />
      </div>
    )

  const first = lines[0]!
  const worst = lines.reduce((a, b) => (SEVERITY[b.pace] > SEVERITY[a.pace] ? b : a))
  const starts = lines.map((l) => l.lineStart).filter((d): d is string => Boolean(d)).sort()
  const ends = lines.map((l) => l.lineEnd).filter((d): d is string => Boolean(d)).sort()
  const short = summary.atStake < 0
  const rows: LineTableRow[] = lines
    .map((line) => ({ line, issue: lineIssue(line, countTo), href: pacingHref(lineDeepDiveHref(line), filters) }))
    .sort((a, b) => Number(Boolean(b.issue)) - Number(Boolean(a.issue)) || SEVERITY[b.line.pace] - SEVERITY[a.line.pace])
  const fine = lines.filter((line) => !summary.issues.some((item) => item.line === line))

  return (
    <div className="space-y-4">
      <div>
        {back}
        <p className="text-sm text-muted-foreground">
          {first.client} · <span className="font-mono">{first.mba}</span>
          {starts[0] && ends.length ? ` · ${formatDateShort(starts[0])} to ${formatDateShort(ends.at(-1)!)}` : ""} · {lines.length}{" "}
          {lines.length === 1 ? "line" : "lines"}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-semibold">{first.campaignName}</h2>
          <span className="ml-auto">
            <PaceBadge line={worst} />
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
        {summary.countsOnly ? (
          <Tile label="Spent of booked" value="Counts only" note="These lines pace on served counts, not spend" />
        ) : (
          <>
            <Tile label="Spent of booked" value={formatWholeMoney(summary.spent)} note={`of ${formatWholeMoney(summary.booked)}`} />
            <Tile
              label={`Against expected to ${formatDateShort(countTo)}`}
              value={Number.isFinite(summary.pctOfExpected) ? `${Math.round(summary.pctOfExpected)}%` : "—"}
              note={`expected ${formatWholeMoney(summary.expected)}`}
            />
            <Tile
              label="At this pace it finishes"
              value={summary.atStake === 0 ? "On budget" : `${formatWholeMoney(Math.abs(summary.atStake))} ${short ? "short" : "over"}`}
              note={`projected ${formatWholeMoney(summary.finish)}`}
              tone={summary.atStake === 0 ? undefined : "critical"}
            />
          </>
        )}
        <Tile label="Lines to fix" value={`${summary.linesToFix} of ${summary.lineCount}`} note={summary.issues.length > summary.linesToFix ? `${summary.issues.length - summary.linesToFix} more to watch` : undefined} />
        <Tile
          label="KPIs"
          value={summary.kpisWithTarget ? `${summary.kpisOnTarget} of ${summary.kpisWithTarget}` : "No targets"}
          note={summary.kpisWithTarget ? "on target" : "No KPI target saved on the plan"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="campaign-pacing" className="space-y-2 rounded-card border border-border bg-card p-4">
          <h3 id="campaign-pacing" className="text-base font-semibold">
            Campaign pacing
          </h3>
          {points.length && !summary.countsOnly ? (
            <>
              <ChartContainer config={CHART} plotHeight={260} className="w-full">
                <ComposedChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={32} />
                  <YAxis width={64} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatWholeMoney(v)} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {countTo ? <ReferenceLine x={formatDateShort(countTo)} stroke="hsl(var(--border))" label={{ value: `Counted to ${formatDateShort(countTo)}`, position: "insideTopLeft", fontSize: 11 }} /> : null}
                  <Line dataKey="expected" stroke="var(--color-expected)" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  <Line dataKey="delivered" stroke="var(--color-delivered)" strokeWidth={2} dot={{ r: 4 }} connectNulls={false} />
                  <Line dataKey="projected" stroke="var(--color-projected)" strokeWidth={2} strokeDasharray="2 4" dot={false} connectNulls={false} />
                </ComposedChart>
              </ChartContainer>
              <p className="text-xs text-muted-foreground">
                Dashed grey is the plan to date, summed over the lines that report spend. Solid is delivered
                {points.filter((p) => p.delivered != null).length > 1 ? "" : " (one point: some lines report estimated or partner figures, so daily spend is not drawn)"}.
                The dotted line runs to where the campaign finishes at its current pace.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No spend chart: these lines pace on served counts.</p>
          )}
        </section>

        <section aria-labelledby="campaign-todo" className="space-y-3 rounded-card border border-border bg-card p-4">
          <h3 id="campaign-todo" className="text-base font-semibold">
            What to do, in order
          </h3>
          <ol className="divide-y divide-border">
            {summary.issues.map(({ line, issue }, i) => (
              <li key={`${line.channel}:${line.lineItemId}`} className="flex items-center gap-3 py-2">
                <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-snug">{issue.suggestion}</span>
                  <span className="block text-xs text-muted-foreground">
                    {lineName(line)}
                    {issue.moneyAtStake ? ` · ${formatWholeMoney(Math.abs(issue.moneyAtStake))} ${issue.moneyAtStake < 0 ? "short" : "over"}` : ""}
                  </span>
                </span>
                <Button asChild size="sm">
                  <Link href={pacingHref(lineDeepDiveHref(line), filters)}>
                    Open line
                    <ChevronRight aria-hidden className="ml-1 h-3 w-3" />
                  </Link>
                </Button>
              </li>
            ))}
            {fine.length ? (
              <li className="flex items-center gap-3 py-2">
                <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                  {summary.issues.length + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Nothing to change</span>
                  <span className="block text-xs text-muted-foreground">
                    {fine.map(lineName).join(", ")} {fine.length === 1 ? "is" : "are"} on track
                  </span>
                </span>
              </li>
            ) : null}
          </ol>
          <div className="flex flex-wrap gap-2">
            {planner ? (
              <Button type="button" size="sm" variant="outline" className="text-xs" onClick={() => planner.open(first.mba)}>
                Plan a scenario for the whole campaign
              </Button>
            ) : null}
            <AvaPacingCommentaryAction />
          </div>
        </section>
      </div>

      <LineTableCard title="Lines" count={`${lines.length} ${lines.length === 1 ? "line" : "lines"}`}>
        <LineTable rows={rows} asOf={countTo} variant="campaign" caption={`Every live line of ${first.campaignName}`} highlight={highlight} />
      </LineTableCard>
    </div>
  )
}
