"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useParams, useSearchParams } from "next/navigation"
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts"
import { Button } from "@/components/ui/button"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import {
  CHANNEL_LABEL,
  FixedCostFromNote,
  KpiChips,
  LineActions,
  PaceBadge,
  PacingBullet,
  PlatformLevelsTable,
} from "@/components/pacing/lines/LineParts"
import { usePacingLines } from "@/components/pacing/lines/usePacingLines"
import {
  formatCount,
  formatWholeMoney,
} from "@/lib/pacing/channel/lineCardFormat"
import { formatDateShort } from "@/lib/format/date"
import { lineDaysLeft } from "@/lib/pacing/channel/lineCardPace"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import type { CampaignDetailPayload } from "@/lib/pacing/detail/types"
import {
  lineChartMetric,
  lineChartSeries,
  lineDailyMatchesCard,
  lineDays,
  type LineChartPoint,
} from "@/lib/pacing/lines/lineDeepDive"
import {
  kpiChipsForLine,
  lineIssue,
  lineMoneyAtStake,
} from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"

const CUMULATIVE: ChartConfig = {
  delivered: { label: "Delivered", color: "var(--tone-action)" },
  expected: { label: "Expected by plan", color: "hsl(var(--foreground))" },
  projected: { label: "Projected finish", color: "var(--tone-attention-fg)" },
}

const DAILY: ChartConfig = {
  daily: { label: "Delivered that day", color: "var(--tone-action)" },
  dailyPlan: { label: "Plan for the day", color: "hsl(var(--foreground))" },
}

/** NaN is "no recompute", not zero: show a dash. */
function pctLabel(pct: number): string {
  return Number.isFinite(pct) ? `${Math.round(pct)}%` : "—"
}

function Tile({
  label,
  value,
  note,
}: {
  label: string
  value: string
  note?: string
}) {
  return (
    <div className="rounded-card border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  )
}

/** Loads the campaign's daily rows (same route as the campaign detail) and keeps this line's. */
function useCampaignDaily(mba: string | null, asOfDate: string) {
  const [payload, setPayload] = useState<CampaignDetailPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!mba) return
    let cancelled = false
    setPayload(null)
    setError(null)
    const qs = new URLSearchParams({ asOfDate })
    fetch(`/api/pacing/campaign/${encodeURIComponent(mba)}?${qs}`, {
      credentials: "include",
    })
      .then(async (r) => {
        if (!r.ok) {
          const body = (await r.json().catch(() => null)) as {
            error?: string
          } | null
          throw new Error(body?.error || `HTTP ${r.status}`)
        }
        return (await r.json()) as CampaignDetailPayload
      })
      .then((json) => {
        if (!cancelled) setPayload(json)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [mba, asOfDate])
  return { payload, error }
}

function LineCharts({
  line,
  points,
  metric,
  dailyTrusted,
}: {
  line: PacingLine
  points: LineChartPoint[]
  metric: "spend" | "impressions"
  dailyTrusted: boolean
}) {
  const [asTable, setAsTable] = useState(false)
  const money = metric === "spend"
  const fmt = (v: number) => (money ? formatWholeMoney(v) : formatCount(v))
  const data = points.map((p) => ({ ...p, label: formatDateShort(p.date) }))
  const booked = money ? line.budget : null
  return (
    <section
      className="space-y-3 rounded-card border border-border bg-card p-4"
      aria-labelledby="line-trend"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="line-trend" className="text-sm font-semibold">
          {money ? "Spend over the flight" : "Impressions over the flight"}
        </h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Show charts" : "Show as table"}
        </Button>
      </div>
      {asTable ? (
        <div className="max-h-[480px] overflow-auto">
          <table className="w-full text-xs">
            <caption className="sr-only">
              Daily delivery for {line.lineItemId} against plan
            </caption>
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">
                  Day
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Delivered
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Plan
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Delivered to date
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  Expected to date
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.date} className="border-t border-border">
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">
                    {formatDateShort(p.date)}
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {p.daily == null ? "—" : fmt(p.daily)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {fmt(p.dailyPlan)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {p.delivered == null ? "—" : fmt(p.delivered)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {fmt(p.expected)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <ChartContainer
            config={CUMULATIVE}
            plotHeight={260}
            className="w-full"
          >
            <ComposedChart
              data={data}
              margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                minTickGap={24}
              />
              <YAxis
                width={56}
                tickLine={false}
                axisLine={false}
                tickFormatter={fmt}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              {booked ? (
                <ReferenceLine
                  y={booked}
                  stroke="hsl(var(--muted-foreground))"
                  strokeDasharray="2 4"
                  label={{
                    value: "Booked",
                    position: "insideTopLeft",
                    fontSize: 11,
                  }}
                />
              ) : null}
              <Line
                dataKey="expected"
                stroke="var(--color-expected)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
              />
              <Line
                dataKey="projected"
                stroke="var(--color-projected)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                connectNulls={false}
              />
              <Line
                dataKey="delivered"
                stroke="var(--color-delivered)"
                strokeWidth={2}
                dot={false}
                connectNulls={false}
              />
            </ComposedChart>
          </ChartContainer>
          {dailyTrusted ? (
            <>
              <h3 className="text-sm font-semibold">Each day against plan</h3>
              <ChartContainer
                config={DAILY}
                plotHeight={200}
                className="w-full"
              >
                <ComposedChart
                  data={data}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    width={56}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={fmt}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar
                    dataKey="daily"
                    fill="var(--color-daily)"
                    radius={[4, 4, 0, 0]}
                  />
                  <Line
                    dataKey="dailyPlan"
                    type="stepAfter"
                    stroke="var(--color-dailyPlan)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                  />
                </ComposedChart>
              </ChartContainer>
            </>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {dailyTrusted
              ? ""
              : `Daily delivery is not drawn: this line's ${money ? "spend" : "counts"} come from ${money ? "estimated, reported or direct figures" : "the partner's file"}, not the daily platform rows. Delivered to date is ${fmt(money ? line.spend : (line.impressions ?? 0))}. `}
            Solid green is delivered. Dashed dark is the plan. Dashed amber runs
            from today to where the line finishes at its current pace.
            {booked ? " The dotted line is the booked total." : ""}
          </p>
        </>
      )}
    </section>
  )
}

export function LineDeepDiveClient() {
  const params = useParams<{ lineItemId: string }>()
  const search = useSearchParams()
  const id = decodeURIComponent(params.lineItemId ?? "")
    .trim()
    .toLowerCase()
  const mbaParam = search.get("mba")?.trim().toLowerCase() ?? ""
  const { data, error, retry } = usePacingLines()
  const asOfDate = usePacingFilterStore((s) => s.filters.as_of_date)

  const line = useMemo(
    () =>
      data?.lines.find(
        (l) =>
          l.lineItemId.toLowerCase() === id &&
          (!mbaParam || l.mba.toLowerCase() === mbaParam),
      ) ?? null,
    [data, id, mbaParam],
  )
  const daily = useCampaignDaily(line?.mba ?? null, asOfDate)
  const countTo = data?.countToDate ?? ""
  const points = useMemo(
    () =>
      line && daily.payload
        ? lineChartSeries(
            line,
            lineDays(daily.payload.daily.table, line.lineItemId),
            countTo,
            lineDailyMatchesCard(line),
          )
        : [],
    [line, daily.payload, countTo],
  )

  const back = (
    <nav aria-label="Breadcrumb" className="text-sm">
      <Link href="/pacing/lines" className="underline-offset-4 hover:underline">
        All live lines
      </Link>
      <span aria-hidden className="px-1 text-muted-foreground">
        /
      </span>
      <span aria-current="page" className="font-mono">
        {line?.lineItemId ?? id}
      </span>
    </nav>
  )

  if (error)
    return (
      <ErrorState
        title="Pacing lines did not load"
        message={error}
        onRetry={retry}
      />
    )
  if (!data) return <LoadingState rows={6} />
  if (!line)
    return (
      <div className="space-y-3">
        {back}
        <EmptyState
          title="Line not live"
          message="This line is not live on a published plan for the chosen date, or you cannot see its client."
        />
      </div>
    )

  const issue = lineIssue(line, countTo)
  const stake = lineMoneyAtStake(line)
  const money = !line.verificationOnly
  return (
    <div className="space-y-4">
      {back}
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">
            {line.platform || CHANNEL_LABEL[line.channel]}{" "}
            <span className="font-mono text-base text-muted-foreground">
              {line.lineItemId}
            </span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {line.client} · {line.campaignName} ·{" "}
            <span className="font-mono">{line.mba}</span> ·{" "}
            {CHANNEL_LABEL[line.channel]}
            {line.buyType ? ` · ${line.buyType}` : ""}
            {line.ended ? " · Ended" : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {adminCountToLabel(data.asOfDate, countTo)}
          </p>
          <FixedCostFromNote line={line} />
        </div>
        <div className="ml-auto flex items-center gap-3">
          <PaceBadge line={line} />
          <PacingBullet line={line} />
        </div>
      </header>

      {issue ? (
        <section
          aria-label="What to do"
          className="rounded-card border border-border bg-muted/30 p-3 text-sm"
        >
          <p>{issue.what}</p>
          <p>
            <span className="text-muted-foreground">Suggested:</span>{" "}
            <b>{issue.suggestion}</b>
          </p>
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {money ? (
          <>
            <Tile
              label="Spent of booked"
              value={formatWholeMoney(line.spend)}
              note={`of ${formatWholeMoney(line.budget)}`}
            />
            <Tile
              label="Expected by now"
              value={formatWholeMoney(line.expectedToDate)}
              note={`${pctLabel(line.linePct)} delivered of expected`}
            />
            <Tile
              label="Yesterday"
              value={formatWholeMoney(line.yesterday)}
              note={`plan ${formatWholeMoney(line.perDayPlan)} a day`}
            />
            <Tile
              label="Needed a day"
              value={
                line.perDayLeft != null && line.perDayLeft > 0
                  ? formatWholeMoney(line.perDayLeft)
                  : "—"
              }
              note="to finish on budget"
            />
            <Tile
              label="Money at stake"
              value={stake == null ? "—" : formatWholeMoney(Math.abs(stake))}
              note={
                stake == null
                  ? "projected finish minus booked"
                  : stake < 0
                    ? "short at finish"
                    : "over at finish"
              }
            />
          </>
        ) : (
          <Tile
            label="Served against expected"
            value={pctLabel(line.linePct)}
            note="Counts only, no dollars"
          />
        )}
        <Tile
          label="Days left"
          value={String(lineDaysLeft(line.lineStart, line.lineEnd, countTo))}
        />
      </div>

      <section aria-label="KPIs against target" className="space-y-1">
        <h2 className="text-sm font-semibold">KPIs against target</h2>
        <KpiChips kpis={kpiChipsForLine(line)} />
      </section>

      {daily.error ? (
        <ErrorState title="Daily delivery did not load" message={daily.error} />
      ) : !daily.payload ? (
        <LoadingState rows={4} />
      ) : points.length === 0 ? (
        <EmptyState
          title="No daily rows"
          message="No daily delivery or plan dates for this line yet."
        />
      ) : (
        <LineCharts
          line={line}
          points={points}
          metric={lineChartMetric(line)}
          dailyTrusted={lineDailyMatchesCard(line)}
        />
      )}

      <section
        aria-labelledby="line-levels"
        className="space-y-2 rounded-card border border-border bg-card p-4"
      >
        <h2 id="line-levels" className="text-sm font-semibold">
          Platform breakdown
        </h2>
        <PlatformLevelsTable line={line} />
      </section>

      <LineActions line={line} showOpenLine={false} />
    </div>
  )
}
