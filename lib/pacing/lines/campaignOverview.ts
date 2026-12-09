import type { LineChartPoint } from "@/lib/pacing/lines/lineDeepDive"
import { lineChartSeries } from "@/lib/pacing/lines/lineDeepDive"
import { compareIssues, lineIssue, lineMoneyAtStake, type LineIssue } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"

/** Lines judged in dollars. Counts-only lines (ad serving verification) never add to money. */
export function dollarLines(lines: PacingLine[]): PacingLine[] {
  return lines.filter((line) => !line.verificationOnly && line.budget > 0)
}

/** Where a line finishes in dollars: booked plus money at stake. A line not started yet is on plan. */
function lineFinish(line: PacingLine): number {
  if (line.sourceState === "not_started") return line.budget
  const stake = lineMoneyAtStake(line)
  return stake == null ? line.budget : line.budget + stake
}

export type CampaignOverviewSummary = {
  booked: number
  spent: number
  /** NaN when nothing is expected yet ("no recompute"): show a dash. */
  pctOfExpected: number
  expected: number
  /** Projected finish (Q160 rule, summed over the dollar lines). */
  finish: number
  /** finish minus booked. Negative is short. */
  atStake: number
  linesToFix: number
  lineCount: number
  kpisOnTarget: number
  kpisWithTarget: number
  /** Every line's issue, fix first then most money at stake. */
  issues: { line: PacingLine; issue: LineIssue }[]
  /** No dollar lines at all: tiles say "Counts only". */
  countsOnly: boolean
}

/** The campaign overview tiles and "What to do, in order", from the campaign's lines. */
export function campaignOverviewSummary(lines: PacingLine[], countTo: string): CampaignOverviewSummary {
  const money = dollarLines(lines)
  const booked = money.reduce((sum, line) => sum + line.budget, 0)
  const spent = money.reduce((sum, line) => sum + line.spend, 0)
  // NaN expected is "no recompute": such a line sits out of the percentage, spend and expected alike.
  const measured = money.filter((line) => Number.isFinite(line.expectedToDate))
  const expected = measured.reduce((sum, line) => sum + line.expectedToDate, 0)
  const measuredSpent = measured.reduce((sum, line) => sum + line.spend, 0)
  const finish = money.reduce((sum, line) => sum + lineFinish(line), 0)
  const issues = lines
    .map((line) => ({ line, issue: lineIssue(line, countTo) }))
    .filter((item): item is { line: PacingLine; issue: LineIssue } => item.issue != null)
    .sort((a, b) => compareIssues(a.issue, b.issue))
  const kpis = lines.flatMap((line) => line.kpis.filter((kpi) => kpi.target && kpi.status !== "no-target"))
  return {
    booked,
    spent,
    expected,
    pctOfExpected: expected > 0 ? (measuredSpent / expected) * 100 : Number.NaN,
    finish,
    atStake: Math.round(finish - booked),
    linesToFix: issues.filter((item) => item.issue.urgency === "fix").length,
    lineCount: lines.length,
    kpisOnTarget: kpis.filter((kpi) => kpi.status === "on-track").length,
    kpisWithTarget: kpis.length,
    issues,
    countsOnly: money.length === 0,
  }
}

export type CampaignChartPoint = {
  date: string
  /** Running total expected by the plan, all dollar lines. */
  expected: number
  /** Running total delivered, up to the counted day. */
  delivered: number | null
  /** Straight line from spend on the counted day to the projected finish. */
  projected: number | null
}

/**
 * Whole-campaign cumulative series. Plan is the sum of each dollar line's
 * plan (lineChartSeries). Delivered is drawn day by day only when every
 * dollar line's daily rows add up to its card (`dailyByLine` holds a series
 * for each); otherwise it is one point, the spend on the counted day.
 */
export function campaignChartSeries(
  lines: PacingLine[],
  countTo: string,
  dailyByLine: Map<string, LineChartPoint[]> | null,
): CampaignChartPoint[] {
  const money = dollarLines(lines)
  const series = money.map((line) => dailyByLine?.get(line.lineItemId.toLowerCase()) ?? lineChartSeries(line, [], countTo, false))
  const dates = [...new Set(series.flatMap((points) => points.map((p) => p.date)))].sort()
  if (dates.length === 0) return []
  const daily = dailyByLine != null && money.every((line) => dailyByLine.has(line.lineItemId.toLowerCase()))
  const at = (points: LineChartPoint[], date: string, key: "expected" | "delivered"): number => {
    let value = 0
    for (const p of points) {
      if (p.date > date) break
      value = p[key] ?? value
    }
    return value
  }
  const spent = money.reduce((sum, line) => sum + line.spend, 0)
  const finish = money.reduce((sum, line) => sum + lineFinish(line), 0)
  const last = dates.at(-1)!
  const counted = countTo < dates[0]! ? null : countTo > last ? last : countTo
  const span = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000
  return dates.map((date) => {
    const point: CampaignChartPoint = {
      date,
      expected: series.reduce((sum, points) => sum + at(points, date, "expected"), 0),
      delivered: null,
      projected: null,
    }
    if (counted && date <= counted) {
      if (daily) point.delivered = series.reduce((sum, points) => sum + at(points, date, "delivered"), 0)
      if (date === counted) point.delivered = spent
    }
    if (counted && counted < last && date >= counted) {
      point.projected = spent + ((finish - spent) * span(counted, date)) / span(counted, last)
    }
    return point
  })
}

/** Which view a campaign overview was opened from, for its Back link. */
export type OverviewFrom = "today" | "channels"

/** The campaign overview page (Q184), with the line the person clicked marked and where Back goes. */
export function campaignOverviewPath(mba: string, lineItemId?: string, from?: OverviewFrom): string {
  const p = new URLSearchParams()
  if (lineItemId) p.set("line", lineItemId)
  if (from) p.set("from", from)
  const qs = p.toString()
  return `/pacing/campaign/${encodeURIComponent(mba)}${qs ? `?${qs}` : ""}`
}
