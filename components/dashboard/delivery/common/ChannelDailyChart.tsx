"use client"

import { useMemo, useRef, useState } from "react"
import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"

import { ChartExportToolbar, exportCsv, exportPng } from "@/components/charts/system"
import { ChartContainer, type ChartConfig } from "@/components/ui/chart"
import { chartExportFilename } from "@/lib/charts/chartExport"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"

import {
  DELIVERY_CHART_HEIGHT_CLASS,
  deliveryAxisPlan,
  deliveryChartEmptyCopy,
  formatDeliveryValue,
  type DeliveryValueFormat,
} from "./deliveryChartSpec"
import { daysBetweenISO, isCivilDateISO } from "@/lib/dates/civil"

type Row = Record<string, string | number>

/** Q489: one measure at a time. Spend, then the deliverable, then clicks. */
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

/** Measures the rows carry, one per id, in switch order. */
export function chartMeasures(
  daily: readonly Row[],
  planned: { spend?: number; deliverable?: number } = {},
): ChannelChartMeasure[] {
  const out: ChannelChartMeasure[] = []
  for (const measure of MEASURE_KEYS) {
    if (out.some((m) => m.id === measure.id)) continue
    if (!daily.some((row) => typeof row[measure.key] === "number" && Number.isFinite(row[measure.key] as number))) continue
    const total = measure.id === "clicks" ? undefined : planned[measure.id]
    out.push({ ...measure, ...(total != null && total > 0 ? { planned: total } : {}) })
  }
  return out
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
 * Daily delivery for one channel or line (Q489). Bars in the media type
 * colour (Q481), a Spend / Impressions / Clicks switch, a dashed planned
 * daily line, and today's part day in grey. One axis only.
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
}) {
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const measures = useMemo(() => chartMeasures(daily, planned), [daily, planned])
  const [picked, setPicked] = useState<ChannelChartMeasure["id"]>("spend")
  const measure = measures.find((m) => m.id === picked) ?? measures[0]
  const rows = useMemo(
    () =>
      daily
        .filter((row) => !asAtDate || String(row.date) <= asAtDate || String(row.date) === todayISO)
        .map((row) => ({ date: String(row.date ?? ""), value: measure ? Number(row[measure.key] ?? 0) : 0 })),
    [daily, measure, asAtDate, todayISO],
  )
  const ticks = useMemo(() => new Map(deliveryAxisPlan(rows.map((r) => r.date)).map((t) => [t.iso, t])), [rows])
  const perDay = measure ? plannedDaily(measure.planned, startISO, endISO) : null
  const config = useMemo<ChartConfig>(() => ({ value: { label: measure?.label ?? "", color: colour } }), [measure, colour])

  const exportPage = exportName?.mba ?? "campaign"
  const exportTitle = `${exportName?.channel ?? "channel"} daily delivery`
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold text-foreground">Daily delivery</p>
      <div className="flex items-center gap-2">
      {measures.length > 1 ? (
        <Segmented
          value={measure?.id ?? "spend"}
          onValueChange={(value) => value && setPicked(value as ChannelChartMeasure["id"])}
          aria-label="Measure"
        >
          {measures.map((m) => (
            <SegmentedItem key={m.id} value={m.id}>
              {m.label}
            </SegmentedItem>
          ))}
        </Segmented>
      ) : null}
      {measures.length > 0 ? (
        <ChartExportToolbar
          onPng={() => void exportPng(bodyRef.current, chartExportFilename(exportPage, exportTitle, "png"))}
          onCsv={() =>
            exportCsv(
              daily.map((row) => ({
                date: row.date,
                ...Object.fromEntries(measures.map((m) => [m.label, row[m.key] ?? ""])),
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
    <div className="space-y-2" data-chart-measure={measure.id}>
      {header}
      <div ref={bodyRef} className={`w-full bg-card ${DELIVERY_CHART_HEIGHT_CLASS[size]}`}>
        <ChartContainer config={config} className="aspect-auto h-full w-full">
          <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
              domain={[0, (max: number) => Math.max(max, (perDay ?? 0) * 1.15)]}
              tickFormatter={(value: number) => formatDeliveryValue(measure.format, Number(value))}
              width={52}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11 }}
            />
            <Tooltip
              cursor={{ fill: "var(--av-cursor)" }}
              formatter={(value) => [formatDeliveryValue(measure.format, Number(value), 2), measure.label]}
              labelFormatter={(label) => {
                const iso = String(label)
                return iso === todayISO ? `${formatDateShort(iso)} (part day)` : formatDateShort(iso)
              }}
            />
            <Bar dataKey="value" name={measure.label} maxBarSize={28} radius={[2, 2, 0, 0]} isAnimationActive={false}>
              {rows.map((row) => (
                <Cell key={row.date} fill={row.date === todayISO ? "var(--av-axis)" : colour} />
              ))}
            </Bar>
            {perDay != null ? (
              <ReferenceLine
                y={perDay}
                stroke="var(--av-ink)"
                strokeDasharray="4 4"
                label={{
                  value: `Planned daily ${formatDeliveryValue(measure.format, perDay)}`,
                  position: "insideTopRight",
                  fontSize: 11,
                  fill: "var(--av-ink)",
                }}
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
