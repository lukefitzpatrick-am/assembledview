import { addDaysISO, daysBetweenISO } from "@/lib/dates/civil"
import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import type { CampaignDetailDailyTableRow } from "@/lib/pacing/detail/types"
import { lineMoneyAtStake } from "@/lib/pacing/lines/lineIssues"

/** One day of one line, from the campaign detail daily table. */
export type LineDay = {
  date: string
  spend: number
  impressions: number
  clicks: number
  views: number
  results: number
}

/** One day of the line deep dive charts. Null means "not drawn on this day". */
export type LineChartPoint = {
  date: string
  /** Delivered that day (spend, or impressions for counts-only lines). */
  daily: number | null
  /** Plan for that day from the plan bursts. */
  dailyPlan: number
  /** Running total delivered, up to the last counted day. */
  delivered: number | null
  /** Running total expected by the plan. */
  expected: number
  /** Straight line from today's total to the projected finish. */
  projected: number | null
}

const EPOCH = "2000-01-01"

function dayNumber(iso: string): number {
  return daysBetweenISO(EPOCH, iso)
}

function isoFromDayNumber(n: number): string {
  return addDaysISO(EPOCH, n)
}

/** This line's days from the campaign daily table, oldest first. Line ids match without case. */
export function lineDays(
  table: readonly CampaignDetailDailyTableRow[],
  lineItemId: string,
): LineDay[] {
  const id = lineItemId.trim().toLowerCase()
  const days: LineDay[] = []
  for (const row of table) {
    for (const line of row.lines) {
      if (line.lineItemId.trim().toLowerCase() !== id) continue
      const day = days.at(-1)?.date === row.date ? days.at(-1)! : null
      if (day) {
        day.spend += line.spend
        day.impressions += line.impressions
        day.clicks += line.clicks
        day.views += line.views
        day.results += line.results
      } else {
        days.push({
          date: row.date,
          spend: line.spend,
          impressions: line.impressions,
          clicks: line.clicks,
          views: line.views,
          results: line.results,
        })
      }
    }
  }
  return days.toSorted((a, b) => a.date.localeCompare(b.date))
}

/** Counts-only lines chart impressions against planned deliverables; the rest chart dollars. */
export function lineChartMetric(
  line: Pick<LineCardModel, "verificationOnly">,
): "spend" | "impressions" {
  return line.verificationOnly ? "impressions" : "spend"
}

/**
 * Cumulative and daily series for the line deep dive, from the line's first
 * burst start to its last burst end.
 *
 * The plan comes from the plan bursts, spread evenly over each burst's days.
 * For dollar lines it is scaled so expected on the last counted day equals the
 * line's own `expectedToDate`, which already carries the channel share. The
 * projection runs from today's total to `spend + money at stake` (the same
 * projected finish the action list uses), so the chart and the issue agree.
 */
export function lineChartSeries(
  line: Pick<
    LineCardModel,
    | "planBursts"
    | "expectedToDate"
    | "spend"
    | "budget"
    | "linePct"
    | "verificationOnly"
    | "lineStart"
    | "lineEnd"
  >,
  days: readonly LineDay[],
  countTo: string,
): LineChartPoint[] {
  const metric = lineChartMetric(line)
  const bursts = line.planBursts
    .filter((b) => b.start && b.end && b.end >= b.start)
    .map((b) => {
      const start = dayNumber(b.start)
      const end = dayNumber(b.end)
      const amount = metric === "spend" ? b.budget : b.calculatedValue
      return {
        start,
        end,
        perDay: (Number.isFinite(amount) ? amount : 0) / (end - start + 1),
      }
    })
  const starts = bursts.map((b) => b.start)
  const ends = bursts.map((b) => b.end)
  if (line.lineStart) starts.push(dayNumber(line.lineStart))
  if (line.lineEnd) ends.push(dayNumber(line.lineEnd))
  if (starts.length === 0 || ends.length === 0) return []
  const first = Math.min(...starts)
  const last = Math.max(...ends)
  const today = dayNumber(countTo)
  if (!(last >= first) || last - first > 1100) return []

  const planOn = (d: number) =>
    bursts.reduce(
      (sum, b) => (d >= b.start && d <= b.end ? sum + b.perDay : sum),
      0,
    )
  let rawExpectedToday = 0
  for (let d = first; d <= Math.min(today, last); d += 1)
    rawExpectedToday += planOn(d)
  const scale =
    metric === "spend" && rawExpectedToday > 0 && line.expectedToDate > 0
      ? line.expectedToDate / rawExpectedToday
      : 1

  const delivered = new Map(
    days.map((day) => [
      day.date,
      metric === "spend" ? day.spend : day.impressions,
    ]),
  )
  const atStake = metric === "spend" ? lineMoneyAtStake(line) : null
  const finish = atStake == null ? null : line.budget + atStake

  const points: LineChartPoint[] = []
  let runDelivered = 0
  let runExpected = 0
  let deliveredToday: number | null = null
  for (let d = first; d <= last; d += 1) {
    const date = isoFromDayNumber(d)
    const dailyPlan = planOn(d) * scale
    runExpected += dailyPlan
    const counted = d <= today
    const daily = counted ? (delivered.get(date) ?? 0) : null
    if (daily != null) runDelivered += daily
    if (d === today) deliveredToday = runDelivered
    points.push({
      date,
      daily,
      dailyPlan,
      delivered: counted ? runDelivered : null,
      expected: runExpected,
      projected: null,
    })
  }
  // Projection: from the last counted day to the end, only while the line is still running.
  if (finish != null && deliveredToday != null && today < last) {
    for (const point of points) {
      const d = dayNumber(point.date)
      if (d < today) continue
      point.projected =
        deliveredToday +
        ((finish - deliveredToday) * (d - today)) / (last - today)
    }
  }
  return points
}
