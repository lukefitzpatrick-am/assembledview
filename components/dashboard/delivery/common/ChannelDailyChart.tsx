"use client"

import { useMemo, useRef } from "react"
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"

import { ChartExportToolbar, exportCsv, exportPng } from "@/components/charts/system"
import { ChartContainer, type ChartConfig } from "@/components/ui/chart"
import { chartExportFilename } from "@/lib/charts/chartExport"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"

import {
  DELIVERY_CHART_COLOUR,
  DELIVERY_CHART_HEIGHT_CLASS,
  deliveryAxisPlan,
  deliveryChartEmptyCopy,
  formatDeliveryValue,
  type DeliveryValueFormat,
} from "./deliveryChartSpec"
import { daysBetweenISO, isCivilDateISO } from "@/lib/dates/civil"

type Row = Record<string, string | number>

/** A measure the rows carry. Spend, then the deliverable, then clicks. */
export type ChannelChartMeasure = {
  id: "spend" | "deliverable" | "clicks"
  key: string
  label: string
  format: DeliveryValueFormat
  /** Planned total for the flight, for the dashed planned daily line. */
  planned?: number
}

const MEASURE_KEYS: ReadonlyArray<Omit<ChannelChartMeasure, "planned">> = [
  { id: "spend", key: "amount_spent", label: "Spend", format: "dollars" },
  { id: "spend", key: "cost", label: "Spend", format: "dollars" },
  { id: "deliverable", key: "impressions", label: "Impressions", format: "compact" },
  { id: "deliverable", key: "video_3s_views", label: "Views", format: "compact" },
  { id: "clicks", key: "clicks", label: "Clicks", format: "compact" },
]

/** Measures the rows carry, one per id, in that order. */
export function chartMeasures(
  daily: readonly Row[],
  planned: { spend?: number; deliverable?: number } = {},
): ChannelChartMeasure[] {
  return rowMeasures(daily, planned).filter((m, i, all) => all.findIndex((other) => other.id === m.id) === i)
}

/** Every measure the rows carry, in order (one per key, not per id). */
export function rowMeasures(
  daily: readonly Row[],
  planned: { spend?: number; deliverable?: number } = {},
): ChannelChartMeasure[] {
  return MEASURE_KEYS.filter((measure) =>
    daily.some((row) => typeof row[measure.key] === "number" && Number.isFinite(row[measure.key] as number)),
  ).map((measure) => {
    const total = measure.id === "clicks" ? undefined : planned[measure.id]
    return { ...measure, ...(total != null && total > 0 ? { planned: total } : {}) }
  })
}

/**
 * One combined chart: the first measure as bars on the left axis and a line
 * on the right axis. The line is the one the panel names by buy type
 * (`deliveredLineSeries`), else the next measure.
 */
export function chartPair(
  measures: readonly ChannelChartMeasure[],
  named?: ChannelChartMeasure,
): {
  bar: ChannelChartMeasure | undefined
  line: ChannelChartMeasure | undefined
} {
  const bar = measures[0]
  // The panel names its line by buy type; one that repeats the bars falls back to the next measure.
  return { bar, line: named && named.key !== bar?.key ? named : measures[1] }
}

function daysInclusive(startISO: string, endISO: string): number {
  const start = startISO.slice(0, 10)
  const end = endISO.slice(0, 10)
  if (!isCivilDateISO(start) || !isCivilDateISO(end)) return 0
  const days = daysBetweenISO(start, end)
  return days >= 0 ? days + 1 : 0
}

/** Flat average: planned total over the flight's days. */
export function plannedDaily(planned: number | undefined, startISO: string, endISO: string): number | null {
  const days = daysInclusive(startISO, endISO)
  return planned != null && planned > 0 && days > 0 ? planned / days : null
}

function DateTick({ x = 0, y = 0, payload, ticks }: { x?: number; y?: number; payload?: { value?: string }; ticks: Map<string, { day: string; month: string }> }) {
  const tick = ticks.get(String(payload?.value ?? ""))
  if (!tick) return <g />
  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor="middle" className="num fill-muted-foreground text-[10px]">
        <tspan x="0" dy="12">{tick.day}</tspan>
        {tick.month ? <tspan x="0" dy="12">{tick.month}</tspan> : null}
      </text>
    </g>
  )
}

/**
 * Daily delivery for one channel or line. Spend bars in the media type colour
 * (Q481) on the left axis, the delivered unit as a line on the right axis, a
 * dashed planned daily line for the bars, and today's part day in grey.
 */
export function ChannelDailyChart({
  daily,
  colour,
  startISO,
  endISO,
  planned,
  startsOn,
  asAtDate,
  todayISO = getMelbourneTodayISO(),
  size = "channel",
  exportName,
  lineSeries,
}: {
  daily: readonly Row[]
  colour: string
  startISO: string
  endISO: string
  planned?: { spend?: number; deliverable?: number }
  startsOn?: string | null
  asAtDate?: string | null
  todayISO?: string
  size?: "channel" | "line"
  /** MBA and channel key for the PNG and CSV file name. */
  exportName?: { mba: string; channel: string }
  /** The right-axis line the panel picked by buy type, with its legend note. */
  lineSeries?: { key: string; label: string; note?: string }
}) {
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const all = useMemo(() => rowMeasures(daily, planned), [daily, planned])
  const measures = useMemo(() => chartMeasures(daily, planned), [daily, planned])
  const lineKey = lineSeries?.key
  const lineLabel = lineSeries?.label
  const { bar: measure, line } = useMemo(() => {
    const named = all.find((m) => m.key === lineKey)
    return chartPair(measures, named && lineLabel ? { ...named, label: lineLabel } : named)
  }, [all, measures, lineKey, lineLabel])
  const lineNote = line && line.key === lineKey ? lineSeries?.note : undefined
  const rows = useMemo(
    () =>
      daily
        .filter((row) => !asAtDate || String(row.date) <= asAtDate || String(row.date) === todayISO)
        .map((row) => ({
          date: String(row.date ?? ""),
          value: measure ? Number(row[measure.key] ?? 0) : 0,
          ...(line ? { line: Number(row[line.key] ?? 0) } : {}),
        })),
    [daily, measure, line, asAtDate, todayISO],
  )
  const ticks = useMemo(() => new Map(deliveryAxisPlan(rows.map((r) => r.date)).map((t) => [t.iso, t])), [rows])
  const perDay = measure ? plannedDaily(measure.planned, startISO, endISO) : null
  const config = useMemo<ChartConfig>(
    () => ({
      value: { label: measure?.label ?? "", color: colour },
      ...(line ? { line: { label: line.label, color: DELIVERY_CHART_COLOUR.metric } } : {}),
    }),
    [measure, line, colour],
  )

  const exportPage = exportName?.mba ?? "campaign"
  const exportTitle = `${exportName?.channel ?? "channel"} daily delivery`
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold text-foreground">Daily delivery</p>
      <div className="flex items-center gap-3">
        {measure && line ? (
          <ul className="flex items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: colour }} />
              {measure.label}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-3 rounded-full bg-[var(--av-ink)]" />
              {lineNote ? `${line.label} (${lineNote})` : line.label}
            </li>
          </ul>
        ) : null}
        {all.length > 0 ? (
          <ChartExportToolbar
            onPng={() => void exportPng(bodyRef.current, chartExportFilename(exportPage, exportTitle, "png"))}
            onCsv={() =>
              exportCsv(
                daily.map((row) => ({
                  date: row.date,
                  ...Object.fromEntries(all.map((m) => [m.label, row[m.key] ?? ""])),
                })),
                chartExportFilename(exportPage, exportTitle, "csv"),
              )
            }
          />
        ) : null}
      </div>
    </div>
  )

  if (!measure || rows.length === 0) {
    return (
      <div className="space-y-2">
        {header}
        <p className="py-8 text-center text-sm text-muted-foreground">
          {deliveryChartEmptyCopy({ startsOn, asAtDate, todayISO })}
        </p>
      </div>
    )
  }

  const partDay = rows.some((r) => r.date === todayISO)
  return (
    <div className="space-y-2" data-chart-measure={measure.id} data-chart-line={line?.key}>
      {header}
      <div ref={bodyRef} className={`w-full bg-card ${DELIVERY_CHART_HEIGHT_CLASS[size]}`}>
        <ChartContainer config={config} className="aspect-auto h-full w-full">
          <ComposedChart data={rows} margin={{ top: 8, right: line ? 0 : 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--av-grid)" />
            <XAxis
              dataKey="date"
              ticks={[...ticks.keys()]}
              tick={<DateTick ticks={ticks} />}
              interval={0}
              height={40}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              yAxisId="bar"
              domain={[0, (max: number) => Math.max(max, (perDay ?? 0) * 1.15)]}
              tickFormatter={(value: number) => formatDeliveryValue(measure.format, Number(value))}
              width={52}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11 }}
            />
            {line ? (
              <YAxis
                yAxisId="line"
                orientation="right"
                domain={[0, "auto"]}
                tickFormatter={(value: number) => formatDeliveryValue(line.format, Number(value))}
                width={48}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11 }}
              />
            ) : null}
            <Tooltip
              cursor={{ fill: "var(--av-cursor)" }}
              formatter={(value, _name, item) => {
                const m = item?.dataKey === "line" && line ? line : measure
                return [formatDeliveryValue(m.format, Number(value), 2), m.label]
              }}
              labelFormatter={(label) => {
                const iso = String(label)
                return iso === todayISO ? `${formatDateShort(iso)} (part day)` : formatDateShort(iso)
              }}
            />
            <Bar yAxisId="bar" dataKey="value" name={measure.label} maxBarSize={28} radius={[2, 2, 0, 0]} isAnimationActive={false}>
              {rows.map((row) => (
                <Cell key={row.date} fill={row.date === todayISO ? "var(--av-axis)" : colour} />
              ))}
            </Bar>
            {perDay != null ? (
              <ReferenceLine
                yAxisId="bar"
                y={perDay}
                stroke="var(--av-axis)"
                strokeDasharray="4 4"
                label={{
                  value: `Planned daily ${formatDeliveryValue(measure.format, perDay)}`,
                  position: "insideTopRight",
                  fontSize: 11,
                  fill: "var(--av-ink)",
                }}
              />
            ) : null}
            {line ? (
              <Line
                yAxisId="line"
                dataKey="line"
                name={line.label}
                type="monotone"
                stroke={DELIVERY_CHART_COLOUR.metric}
                strokeWidth={2}
                dot={rows.length <= 31 ? { r: 2.5, fill: "var(--av-surface)", strokeWidth: 1.5 } : false}
                isAnimationActive={false}
              />
            ) : null}
          </ComposedChart>
        </ChartContainer>
      </div>
      {partDay ? (
        <p className="text-xs text-muted-foreground">Today is a part day and shows grey.</p>
      ) : null}
    </div>
  )
}
