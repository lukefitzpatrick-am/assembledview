/**
 * Dashboard daily-chart series. Shared with the report deck so both
 * axes stay the same lists. No React.
 */

export type ChannelChartSeries = {
  key: string
  label: string
  yAxis: "left" | "right"
  /** `percent` rows carry a ratio (1 = 100%, 0.605 = 60.5%), never percentage points. */
  format?: "dollars" | "number" | "compact" | "percent"
  /** Shown beside the label in the chart legend only. */
  note?: string
}

/** Left-axis spend bars: social and programmatic report `amount_spent`, search reports `cost`. */
export const SPEND_CHART_SERIES: ChannelChartSeries = { key: "amount_spent", label: "Spend", yAxis: "left" }
export const SEARCH_COST_CHART_SERIES: ChannelChartSeries = { key: "cost", label: "Cost", yAxis: "left" }

const IMPRESSIONS_LINE: ChannelChartSeries = { key: "impressions", label: "Impressions", yAxis: "right" }
const CLICKS_LINE: ChannelChartSeries = { key: "clicks", label: "Clicks", yAxis: "right" }
const VIEWS_LINE: ChannelChartSeries = { key: "video_3s_views", label: "Views", yAxis: "right" }

/** Every key a delivered line can read. Daily rows carry all three. */
export const DELIVERED_LINE_KEYS = ["impressions", "clicks", "video_3s_views"] as const

/**
 * The right-axis delivered line follows the plan buy type (Luke, 22 Dec):
 * CPC is clicks, CPV is views, CPM and every other buy type is impressions.
 */
export function deliveredLineSeries(buyType: string | null | undefined): ChannelChartSeries {
  const key = String(buyType ?? "").trim().toLowerCase()
  if (key === "cpc") return CLICKS_LINE
  if (key === "cpv") return VIEWS_LINE
  return IMPRESSIONS_LINE
}

/**
 * A panel's delivered line. Lines whose buy types give different lines take
 * the line with the most planned spend (first line on a tie), and the note
 * says so in the chart legend.
 */
export function panelDeliveredLineSeries(
  lines: ReadonlyArray<{ series: ChannelChartSeries; plannedSpend?: number | null }>,
): ChannelChartSeries {
  const spendByKey = new Map<string, { series: ChannelChartSeries; spend: number }>()
  for (const line of lines) {
    const entry = spendByKey.get(line.series.key) ?? { series: line.series, spend: 0 }
    const spend = Number(line.plannedSpend ?? 0)
    entry.spend += Number.isFinite(spend) && spend > 0 ? spend : 0
    spendByKey.set(line.series.key, entry)
  }
  let top: { series: ChannelChartSeries; spend: number } | undefined
  for (const entry of spendByKey.values()) if (!top || entry.spend > top.spend) top = entry
  if (!top) return IMPRESSIONS_LINE
  return spendByKey.size > 1 ? { ...top.series, note: "buy type with the most spend" } : top.series
}

export const DIRECT_DIGITAL_IMPRESSIONS_SERIES: ChannelChartSeries = {
  key: "impressions",
  label: "Impressions",
  yAxis: "left",
  format: "number",
}

export const DIRECT_DIGITAL_CLICKS_SERIES: ChannelChartSeries = {
  key: "clicks",
  label: "Clicks",
  yAxis: "right",
  format: "number",
}

export const DIRECT_DIGITAL_COMPLETION_SERIES: ChannelChartSeries = {
  key: "completionRate",
  label: "Completion rate",
  yAxis: "right",
  format: "percent",
}

/** Each line block's delivered line and planned spend (its first card), for `panelDeliveredLineSeries`. */
export function panelLines(
  items: ReadonlyArray<{
    block: {
      progressCards: ReadonlyArray<{ plannedTotal?: number }>
      chart: { kind: string; series?: ReadonlyArray<Omit<ChannelChartSeries, "yAxis"> & { yAxis?: "left" | "right" }> }
    }
  }>,
): Array<{ series: ChannelChartSeries; plannedSpend?: number }> {
  return items.flatMap(({ block }) => {
    const series = block.chart.kind === "daily-delivery" ? block.chart.series?.find((s) => s.yAxis === "right") : undefined
    return series ? [{ series: { ...series, yAxis: "right" as const }, plannedSpend: block.progressCards[0]?.plannedTotal }] : []
  })
}
