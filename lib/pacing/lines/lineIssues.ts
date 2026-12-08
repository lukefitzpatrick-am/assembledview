import { formatRateMoney, formatWholeMoney, kpiChip, ratioOrDash } from "@/lib/pacing/channel/lineCardFormat"
import type { LineCardKpi, LineCardModel } from "@/lib/pacing/channel/lineCardTypes"

/** What needs someone on a line. Order is the Today counter order. */
export type LineIssueKind = "behind" | "over_pacing" | "ahead" | "kpi_off" | "no_delivery"

/** Fix today, or Watch this week. */
type LineIssueUrgency = "fix" | "watch"

export type LineIssue = {
  kind: LineIssueKind
  urgency: LineIssueUrgency
  /** One plain sentence: the number and what it means. */
  what: string
  /** The action, with the number to set when there is one. */
  suggestion: string
  /**
   * Q160: projected finish minus booked. Negative is short, positive is over.
   * Null when the line is judged on counts, not dollars.
   */
  moneyAtStake: number | null
}

/**
 * Not judged on Today: not started yet, the campaign has ended, or the line's
 * own flight finished before the last counted day (`asOf`).
 */
export function isLineInFlight(line: LineCardModel, asOf: string): boolean {
  if (line.ended) return false
  if (line.sourceState === "not_started") return false
  if (line.lineEnd && asOf && line.lineEnd < asOf) return false
  return true
}

/** A line spending faster than this share of expected is projected at this share (early-flight spikes). */
const MAX_PROJECTED_SHARE = 2

/**
 * Q160: projected finish minus booked. Spent so far, plus the rest of the
 * plan at the line's current share of expected (capped at 2×, so one big
 * first day does not read as many times the budget). Follows the burst
 * shape, unlike a straight line. Null for counts-only lines (ad serving
 * verification) and when the pace percent is not a number ("no recompute").
 */
export function lineMoneyAtStake(
  line: Pick<LineCardModel, "verificationOnly" | "budget" | "linePct" | "expectedToDate" | "spend">,
): number | null {
  if (line.verificationOnly || !(line.budget > 0) || !Number.isFinite(line.linePct)) return null
  const share = Math.min(MAX_PROJECTED_SHARE, Math.max(0, line.linePct / 100))
  const restOfPlan = Math.max(0, line.budget - line.expectedToDate)
  return Math.round(line.spend + restOfPlan * share - line.budget)
}

/** Rounds a daily figure to a number someone would type into a platform. */
function aboutDaily(value: number): string {
  const step = value >= 1000 ? 50 : 10
  return formatWholeMoney(Math.max(step, Math.round(value / step) * step))
}

function pctOfExpected(line: LineCardModel): string {
  return `${Math.round(line.linePct)}% of expected`
}

function offKpis(line: LineCardModel): LineCardKpi[] {
  return line.kpis.filter((kpi) => kpi.status === "off-target")
}

function kpiSentence(kpis: LineCardKpi[]): string {
  return kpis
    .map((kpi) => `${kpi.label} is ${kpi.delivered} against a ${kpi.target} target`)
    .join(". ")
}

/** Ad serving verification lines pace on counts, not dollars: no budget to set. */
function countsIssue(line: LineCardModel): LineIssue | null {
  const pct = Number.isFinite(line.linePct) ? `${Math.round(line.linePct)}% of expected` : "not measurable"
  switch (line.pace) {
    case "behind":
      return { kind: "behind", urgency: "fix", what: `Served delivery is ${pct}.`, suggestion: "Check the placements are live and trafficked", moneyAtStake: null }
    case "over_pacing":
      return { kind: "over_pacing", urgency: "fix", what: `Served delivery is ${pct}.`, suggestion: "Check the delivery cap with the supplier", moneyAtStake: null }
    case "ahead":
      return { kind: "ahead", urgency: "watch", what: `Served delivery is ${pct}. Close to over pacing.`, suggestion: "Check the delivery cap with the supplier", moneyAtStake: null }
    case "no_data":
      return {
        kind: "no_delivery",
        urgency: "fix",
        what: `Started ${line.lineStart ?? "already"}. No served delivery has landed.`,
        suggestion: "Confirm the tags are live",
        moneyAtStake: null,
      }
    default:
      return null
  }
}

function paceIssue(line: LineCardModel, stake: number | null): LineIssue | null {
  if (line.verificationOnly) return countsIssue(line)
  const needed = line.perDayLeft
  const neededText = needed != null && needed > 0 ? aboutDaily(needed) : null
  switch (line.pace) {
    case "behind": {
      const tail = stake != null && stake < 0 ? ` At this pace it finishes ${formatWholeMoney(-stake)} short.` : ""
      return {
        kind: "behind",
        urgency: "fix",
        what: `Spend is ${pctOfExpected(line)}.${tail}`,
        suggestion: neededText ? `Raise the daily budget to about ${neededText}` : "Check the line is live and its budget is set",
        moneyAtStake: stake,
      }
    }
    case "over_pacing": {
      const tail = stake != null && stake > 0 ? ` At this pace it finishes ${formatWholeMoney(stake)} over.` : ""
      return {
        kind: "over_pacing",
        urgency: "fix",
        what: `Spending ${pctOfExpected(line)}.${tail}`,
        suggestion: neededText ? `Cap the daily budget at about ${neededText}` : "Pause or cap the line, the budget is spent",
        moneyAtStake: stake,
      }
    }
    case "ahead":
      return {
        kind: "ahead",
        urgency: "watch",
        what: `Spending ${pctOfExpected(line)}. Close to over pacing.`,
        suggestion: neededText ? `Trim the daily budget to about ${neededText}` : "Watch the daily spend",
        moneyAtStake: stake,
      }
    case "no_data":
      if (line.spend > 0) return null
      return {
        kind: "no_delivery",
        urgency: "fix",
        what:
          line.sourceState === "no_source"
            ? `Started ${line.lineStart ?? "already"}. No delivery has landed.`
            : `Started ${line.lineStart ?? "already"}. Nothing has spent yet.`,
        suggestion: "Confirm the line is live and its tracking is in place",
        moneyAtStake: stake,
      }
    default:
      return null
  }
}

/**
 * The one issue Today shows for a line, or null when it needs nobody.
 * Pace comes first; an off-target KPI on a line that is on pace is a watch item.
 * Rule-based only (Q159). AVA's ideas sit apart, marked as AVA's.
 */
export function lineIssue(line: LineCardModel, asOf: string): LineIssue | null {
  if (!isLineInFlight(line, asOf)) return null
  const stake = lineMoneyAtStake(line)
  const pace = paceIssue(line, stake)
  if (pace) return pace
  const off = offKpis(line)
  if (off.length === 0) return null
  return {
    kind: "kpi_off",
    urgency: "watch",
    what: `On pace, but ${kpiSentence(off)}.`,
    suggestion: `Review targeting and bids for ${off.map((kpi) => kpi.label).join(" and ")}`,
    moneyAtStake: stake,
  }
}

/** Fix first, then the most money at stake either way. */
export function compareIssues(a: LineIssue, b: LineIssue): number {
  if (a.urgency !== b.urgency) return a.urgency === "fix" ? -1 : 1
  return Math.abs(b.moneyAtStake ?? 0) - Math.abs(a.moneyAtStake ?? 0)
}

function rateChip(label: string, value: string): LineCardKpi {
  return kpiChip({ label, delivered: value, target: null, source: null, status: "no-target" })
}

function safeDivide(top: number | null, bottom: number | null): number | null {
  if (top == null || bottom == null || !(bottom > 0)) return null
  return top / bottom
}

/**
 * Q154. KPI chips: the plan's targets first. With no target saved, show the
 * rates that matter for the buy type, marked "no target set".
 */
export function kpiChipsForLine(line: LineCardModel): LineCardKpi[] {
  if (line.kpis.some((kpi) => kpi.target)) return line.kpis
  const buy = (line.buyType ?? "").trim().toLowerCase()
  if (buy === "cpc") return [rateChip("CPC", formatRateMoney(line.cpc)), rateChip("CTR", ratioOrDash(line.ctr))]
  if (buy === "cpv") {
    return [
      rateChip("CPV", formatRateMoney(safeDivide(line.spend, line.views))),
      rateChip("View-through rate", ratioOrDash(safeDivide(line.views, line.impressions))),
    ]
  }
  if (buy === "cpa" || buy === "cpl" || buy.includes("conversion")) {
    return [rateChip("Cost per conversion", formatRateMoney(safeDivide(line.spend, line.conversions)))]
  }
  if (buy === "cpm") return [rateChip("CPM", formatRateMoney(line.cpm)), rateChip("CTR", ratioOrDash(line.ctr))]
  return line.kpis
}
