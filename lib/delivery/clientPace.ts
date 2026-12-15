/**
 * Client campaign page pace (Q483 to Q487). One place that decides, for a
 * Channels at a glance row or a channel panel, which figure the status is
 * judged on, what percent of expected it reads, and which spend-source word
 * the client sees. Bands come from `statusFromExpectedPct` (90 / 110 / 115),
 * the same table Pacing uses, so the words match Pacing.
 */

import type { ChannelCoverageEntry } from "@/lib/delivery/channelCoverage"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { statusFromExpectedPct, type ExpectedPaceBand } from "@/lib/pacing/status"

export type { ExpectedPaceBand }

/** Pacing's status words (design guide section 5). "Off pace" is not used. */
export const PACE_WORD: Record<ExpectedPaceBand, string> = {
  "on-track": "On track",
  behind: "Behind",
  ahead: "Ahead",
  "over-pacing": "Over pacing",
  "no-data": "No data",
}

/** Worst first. A family row shows its worst channel. */
const BAND_SEVERITY: readonly ExpectedPaceBand[] = ["over-pacing", "behind", "ahead", "on-track", "no-data"]

/** Delivered as a percent of expected. Null when nothing is expected or delivered is not a number. */
export function pctOfExpected(delivered: number | null | undefined, expected: number | null | undefined): number | null {
  if (typeof delivered !== "number" || !Number.isFinite(delivered)) return null
  if (typeof expected !== "number" || !Number.isFinite(expected) || expected <= 0) return null
  return (delivered * 100) / expected
}

export function bandFromPct(pct: number | null): ExpectedPaceBand {
  // The band reads the whole percent the screen prints, so "90%" is never Behind.
  return statusFromExpectedPct(pct == null ? undefined : Math.round(pct))
}

/**
 * Where a channel's dollars come from, in client words (Q485).
 * `reported` shows no label. `not-reported`: a partner file with delivery and no spend (Q484).
 */
type SpendSource = "reported" | "estimated" | "as-booked" | "not-reported" | "hidden"

export const SPEND_SOURCE_WORD: Record<"estimated" | "as-booked" | "not-reported", string> = {
  estimated: "Estimated",
  "as-booked": "As booked",
  "not-reported": "Spend not reported",
}

export const SPEND_SOURCE_TIP: Record<"estimated" | "as-booked" | "not-reported", string> = {
  estimated:
    "The platform does not report spend for this channel. Spend is worked out from delivery and the plan rate.",
  "as-booked": "This channel has no delivery feed. Spend shows as booked in the plan, day by day.",
  "not-reported": "This partner reports delivery but not spend. Its pace is judged on delivery.",
}

function spendSource(entry: ChannelCoverageEntry): SpendSource {
  if (entry.spendNotReported) return "not-reported"
  if (entry.spendAssumed) return "as-booked"
  if (entry.deliveredSpend == null) return "hidden"
  if (entry.spendEstimated || entry.spendModelled) return "estimated"
  return "reported"
}

export type ChannelPace = {
  /** What the status and percent are judged on. */
  basis: "spend" | "delivery"
  pct: number | null
  band: ExpectedPaceBand
  source: SpendSource
}

/**
 * Status from spend (Q486). When spend is estimated, or not reported, the
 * channel is judged on delivery instead (Q484, Q487), when delivery has an
 * expected figure. As booked spend is judged on spend.
 */
export function channelPace(entry: ChannelCoverageEntry): ChannelPace {
  const source = spendSource(entry)
  const deliveryPct = pctOfExpected(entry.deliveredImpressions, entry.expectedImpressions)
  const onDelivery = (source === "estimated" || source === "not-reported" || source === "hidden") && deliveryPct != null
  const pct = onDelivery ? deliveryPct : pctOfExpected(entry.deliveredSpend, entry.expectedToDate)
  return { basis: onDelivery ? "delivery" : "spend", pct, band: bandFromPct(pct), source }
}

/** The worst band and how many of the bands share it ("Behind 1 of 2"). */
export function worstBand(bands: readonly ExpectedPaceBand[]): { band: ExpectedPaceBand; count: number } {
  for (const band of BAND_SEVERITY) {
    const count = bands.filter((b) => b === band).length
    if (count > 0) return { band, count }
  }
  return { band: "no-data", count: 0 }
}

export type GlanceFamily = "search" | "social" | "programmatic" | "direct" | "traditional" | "other"

/** Pacing's channel order (Search, Social, Programmatic, Direct digital), then traditional media. */
const GLANCE_FAMILY_ORDER: readonly GlanceFamily[] = [
  "search",
  "social",
  "programmatic",
  "direct",
  "traditional",
  "other",
]

const GLANCE_FAMILY_LABEL: Record<GlanceFamily, string> = {
  search: "Search",
  social: "Social",
  programmatic: "Programmatic",
  direct: "Direct digital",
  traditional: "Traditional",
  other: "Awaiting delivery",
}

const DIRECT_KEYS = new Set(["digital-display", "digital-video", "digital-audio", "bvod"])

export function glanceFamily(key: string): GlanceFamily {
  const base = key.split(":")[0]!
  if (base === "search") return "search"
  if (base.startsWith("social-")) return "social"
  if (base.startsWith("programmatic-")) return "programmatic"
  if (DIRECT_KEYS.has(base)) return "direct"
  if (base === "no-source") return "other"
  return "traditional"
}

/** Row name under its family: "Social · Meta" is "Meta", "Prog Video · DV360" is "Video · DV360". */
export function glanceChildLabel(entry: Pick<ChannelCoverageEntry, "key" | "label">): string {
  const family = glanceFamily(entry.key)
  if (family === "social") return entry.label.replace(/^Social\s*·\s*/, "")
  if (family === "programmatic") return entry.label.replace(/^Prog(?:rammatic)?\s+/, "")
  return entry.label
}

export type GlanceFamilyGroup = {
  family: GlanceFamily
  label: string
  entries: ChannelCoverageEntry[]
}

/** Families in Pacing's order; channels inside keep the order they came in. Empty families drop out. */
export function groupGlanceFamilies(entries: readonly ChannelCoverageEntry[]): GlanceFamilyGroup[] {
  return GLANCE_FAMILY_ORDER.map((family) => ({
    family,
    label: GLANCE_FAMILY_LABEL[family],
    entries: entries.filter((entry) => glanceFamily(entry.key) === family),
  })).filter((group) => group.entries.length > 0)
}

/**
 * Money roll-up over the channels whose spend is a number. Delivered and
 * expected use the same channels, so a channel with no spend figure is out
 * of both (Q483). Planned covers every channel.
 */
export function spendRollup(entries: readonly ChannelCoverageEntry[]): {
  delivered: number | null
  expected: number
  planned: number
} {
  let delivered = 0
  let expected = 0
  let planned = 0
  let seen = false
  for (const entry of entries) {
    planned += entry.plannedSpend
    if (typeof entry.deliveredSpend !== "number" || !Number.isFinite(entry.deliveredSpend)) continue
    seen = true
    delivered += entry.deliveredSpend
    expected += entry.expectedToDate ?? 0
  }
  return { delivered: seen ? delivered : null, expected, planned }
}

/** Why a glance row has no pace yet, or null when it is live. The glance and the strip share this. */
export function waitingKind(
  entry: ChannelCoverageEntry,
  todayISO: string,
): "not-started" | "connecting" | "no-source" | null {
  const expected = entry.expectedToDate ?? 0
  if (
    entry.status === "not_started" ||
    (expected === 0 && !(entry.deliveredSpend ?? 0) && entry.startsOn != null && entry.startsOn > todayISO)
  ) {
    return "not-started"
  }
  if (entry.status === "connecting") return "connecting"
  if (entry.status === "no_source" && entry.spendAssumed !== true) return "no-source"
  return null
}

/**
 * Headline strip from the glance rows (Q483): delivered spend is the sum of
 * the channels, against expected from the same channels. Impressions leave
 * out channels counted in views, in delivered and expected alike.
 */
export function stripTotalsFromCoverage(
  allEntries: readonly ChannelCoverageEntry[],
  todayISO: string = getMelbourneTodayISO(),
): {
  deliveredSpend: number | null
  expectedSpend: number | null
  deliveredImpressions: number | null
} {
  // Only the rows the glance paces: a connecting or no source channel has $0 delivered against its expected.
  const entries = allEntries.filter((entry) => waitingKind(entry, todayISO) == null)
  const spend = spendRollup(entries)
  let impressions = 0
  let seenImpressions = false
  for (const entry of entries) {
    if (entry.status !== "reporting" || entry.deliverableLabel === "Views") continue
    if (!Number.isFinite(entry.deliveredImpressions)) continue
    seenImpressions = true
    impressions += entry.deliveredImpressions
  }
  return {
    deliveredSpend: spend.delivered,
    expectedSpend: spend.delivered == null ? null : spend.expected,
    deliveredImpressions: seenImpressions ? impressions : null,
  }
}

/** The progress card fields a panel reads. */
export type PaceCard = { title: string; titleTooltip?: string; pct?: number; progress: number; expected?: number }

/** A spend card is titled with "spend" (same rule as channel coverage). */
export function isSpendCard(card: PaceCard | undefined): boolean {
  return Boolean(card && /spend/i.test(card.title))
}

/**
 * Q485 wording from a spend card: "Assumed spend" is as booked; an estimated
 * or modelled title, or the plan-rate tip on a mixed "Spend" card, is
 * estimated; a mixed card that only adds assumed lines is as booked.
 */
function spendSourceFromCard(card: PaceCard): "as-booked" | "estimated" | null {
  if (/assumed/i.test(card.title)) return "as-booked"
  if (/estimated|modelled/i.test(card.title) || /plan rate/i.test(card.titleTooltip ?? "")) return "estimated"
  if (/assumed/i.test(card.titleTooltip ?? "")) return "as-booked"
  return null
}

export function cardPct(card: PaceCard | undefined): number | null {
  if (!card) return null
  if (typeof card.pct === "number" && Number.isFinite(card.pct)) return card.pct
  return typeof card.expected === "number" && card.expected > 0 && Number.isFinite(card.progress) ? card.progress * 100 : null
}

/**
 * Status for a channel panel or a line row from its [spend, deliverable, ...]
 * cards. Judged on spend (Q486). Estimated spend (Q487) and a partner file
 * with no spend (Q484) are judged on the first deliverable card instead.
 */
export function cardsPace(
  cards: readonly PaceCard[],
  opts: { partnerFile?: boolean } = {},
): {
  statusIndex: number
  /** Index of the spend card, or -1 when the cards hold delivery only. */
  spendIndex: number
  pct: number | null
  band: ExpectedPaceBand
  source: "estimated" | "as-booked" | "not-reported" | null
} {
  const spendIndex = cards.findIndex((card) => isSpendCard(card))
  // No spend card (direct digital with no spend, plan only): judged on the first card.
  if (spendIndex < 0) {
    const pct = cardPct(cards[0])
    return { statusIndex: 0, spendIndex, pct, band: bandFromPct(pct), source: null }
  }
  const deliveryIndex = cards.findIndex((_, index) => index !== spendIndex)
  const spendPct = cardPct(cards[spendIndex])
  const deliveryPct = deliveryIndex < 0 ? null : cardPct(cards[deliveryIndex])
  const notReported = opts.partnerFile === true && !(spendPct != null && spendPct > 0) && deliveryPct != null && deliveryPct > 0
  const source = notReported ? "not-reported" : spendSourceFromCard(cards[spendIndex])
  const onDelivery = (source === "estimated" || source === "not-reported") && deliveryPct != null
  const pct = onDelivery ? deliveryPct : spendPct
  return { statusIndex: onDelivery ? deliveryIndex : spendIndex, spendIndex, pct, band: bandFromPct(pct), source }
}

/** Planned totals for the chart: spend from the spend card, the deliverable from the first other card. */
export function plannedFromCards(cards: readonly (PaceCard & { plannedTotal?: number })[]): { spend?: number; deliverable?: number } {
  return {
    spend: cards.find((card) => isSpendCard(card))?.plannedTotal,
    deliverable: cards.find((card) => !isSpendCard(card))?.plannedTotal,
  }
}

export type MetricGroup = "spend" | "impressions" | "clicks" | "views" | "conversions" | "plays" | "other"

const METRIC_GROUP_ORDER: readonly MetricGroup[] = ["spend", "impressions", "clicks", "views", "conversions", "plays", "other"]

/**
 * [group, place in its set, pattern]. Checked top to bottom, so the more
 * specific names (cost per result, impression share) come before the
 * volume words they contain. Place: volume 0, rate 1, cost 2, value 3, 4.
 */
const METRIC_PATTERNS: ReadonlyArray<readonly [MetricGroup, number, RegExp]> = [
  ["plays", 2, /cost per play/i],
  ["plays", 0, /^plays\b/i],
  ["impressions", 3, /impression share/i],
  ["conversions", 2, /\bcpa\b|cost per (result|conversion|lead|purchase)/i],
  ["conversions", 1, /\bcvr\b|conversion rate/i],
  ["conversions", 3, /\brevenue\b/i],
  ["conversions", 4, /\broas\b/i],
  ["conversions", 0, /\b(conversions?|purchases?|leads?|results?)\b/i],
  ["views", 2, /\bcpv\b/i],
  ["views", 1, /view rate|\bvtr\b|completion rate/i],
  ["views", 0, /\b(views?|video completes?|completes?|thruplays?)\b/i],
  ["clicks", 2, /\bcpc\b/i],
  ["clicks", 1, /\bctr\b/i],
  ["clicks", 0, /\bclicks?\b/i],
  ["impressions", 2, /\bcpm\b/i],
  ["impressions", 1, /frequency/i],
  ["impressions", 0, /\bimpressions?\b|\breach\b/i],
  ["spend", 0, /spend|budget|^cost$/i],
]

/** Which related set a figure belongs to (Clicks with CTR and CPC, Conversions with CVR and CPA, and so on). */
function metricGroup(label: string): { group: MetricGroup; rank: number } {
  const hit = METRIC_PATTERNS.find(([, , pattern]) => pattern.test(label))
  return hit ? { group: hit[0], rank: hit[1] } : { group: "other", rank: 0 }
}

/**
 * Luke 15 Dec: like figures sit together. Items keep their own order when
 * they tie, so a channel's progress card stays ahead of its rate tiles.
 */
export function groupMetrics<T>(items: readonly T[], labelOf: (item: T) => string): Array<{ group: MetricGroup; items: T[] }> {
  const ranked = items.map((item, order) => ({ item, order, ...metricGroup(labelOf(item)) }))
  return METRIC_GROUP_ORDER.map((group) => ({
    group,
    items: ranked
      .filter((entry) => entry.group === group)
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .map((entry) => entry.item),
  })).filter((set) => set.items.length > 0)
}
