import { formatRateMoney, formatWholeMoney, kpiChip, ratioOrDash } from "@/lib/pacing/channel/lineCardFormat"
import type { LineCardKpi, LineCardModel } from "@/lib/pacing/channel/lineCardTypes"

/** What needs someone on a line. Order is the Today counter order. */
export type LineIssueKind = "behind" | "over_pacing" | "ahead" | "kpi_off" | "no_delivery"

/** Fix today, or Watch this week. */
export type LineIssueUrgency = "fix" | "watch"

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

/** Not judged on Today: not started yet, or the campaign has ended. */
export function isLineInFlight(line: LineCardModel): boolean {
  if (line.ended) return false
  if (line.sourceState === "not_started") return false
  return true
}

/**
 * Q160. If spend keeps the same share of expected to the end, the line
 * finishes at booked × that share. Follows the burst shape, unlike a
 * straight line. Counts-only lines (ad serving verification) have no dollars.
 */
export function lineMoneyAtStake(line: LineCardModel): number | null {
  if (line.verificationOnly || !(line.budget > 0)) return null
  const share = Number.isFinite(line.linePct) ? line.linePct / 100 : 0
  return Math.round(line.budget * share - line.budget)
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

function paceIssue(line: LineCardModel, stake: number | null): LineIssue | null {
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
export function lineIssue(line: LineCardModel): LineIssue | null {
  if (!isLineInFlight(line)) return null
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
  if (buy === "cpv") return [rateChip("CPV", formatRateMoney(safeDivide(line.spend, line.views)))]
  if (buy === "cpa" || buy === "cpl" || buy.includes("conversion")) {
    return [rateChip("Cost per conversion", formatRateMoney(safeDivide(line.spend, line.conversions)))]
  }
  if (buy === "cpm") return [rateChip("CPM", formatRateMoney(line.cpm)), rateChip("CTR", ratioOrDash(line.ctr))]
  return line.kpis
}
