/**
 * Media and results on the client hub Overview (Q370-Q373, Luke 14 Dec 2026).
 * Pure helpers: channel mapping, month keys, the chart rows and the rule-written
 * "What moved" notes. Staff only for now (Q374).
 */

import { cpa } from "@/lib/money/rates"

/** Pacing's channel order (Search, Social, Programmatic, Direct digital), then the rest. */
export const HUB_CHANNELS = ["Search", "Social", "Programmatic", "Direct digital", "Other media"] as const
export type HubChannel = (typeof HUB_CHANNELS)[number]

/** Website traffic no paid channel bought: organic, direct, referral, email. */
export const UNPAID_TRAFFIC = "Organic and other" as const
export type TrafficChannel = HubChannel | typeof UNPAID_TRAFFIC

/** A plan media type label (any spelling the dashboard uses) to its hub channel. */
export function channelOfMediaType(label: string): HubChannel {
  const key = label.toLowerCase().replace(/[^a-z]/g, "")
  if (key.includes("search")) return "Search"
  if (key.includes("social") || key.includes("influencer")) return "Social"
  if (key.startsWith("prog")) return "Programmatic"
  if (key.startsWith("digi") || key === "bvod") return "Direct digital"
  return "Other media"
}

const SOCIAL_SOURCES = /(facebook|instagram|^fb$|^ig$|meta|tiktok|linkedin|pinterest|snapchat|reddit|twitter|^x$)/
const PAID_MEDIUMS = new Set(["cpc", "ppc", "cpm", "cpv", "paid", "paidsearch", "paidsocial", "sem"])

/**
 * A GA4 session source and medium to the channel that bought it. Matching is by
 * tagging only, so untagged paid traffic lands in Organic and other.
 */
export function trafficChannelOf(source: string | null, medium: string | null): TrafficChannel {
  const src = (source ?? "").trim().toLowerCase()
  const med = (medium ?? "").trim().toLowerCase().replace(/[\s_-]/g, "")
  if (!med || med === "(none)" || med === "(notset)" || med === "organic" || med === "referral" || med === "email") {
    return UNPAID_TRAFFIC
  }
  if (med.includes("social") && (med.includes("paid") || PAID_MEDIUMS.has(med))) return "Social"
  if (SOCIAL_SOURCES.test(src) && (PAID_MEDIUMS.has(med) || med.includes("paid"))) return "Social"
  if (med.includes("direct")) return "Direct digital"
  if (med === "display" || med === "programmatic" || med === "video" || med === "banner" || med === "cpm" || med === "cpv") {
    return "Programmatic"
  }
  if (med === "cpc" || med === "ppc" || med === "paidsearch" || med === "sem") return "Search"
  return UNPAID_TRAFFIC
}

/** First of each month from start to end (YYYY-MM-01), the same months as the hub's spend buckets. */
export function monthKeysForRange(startISO: string, endISO: string): string[] {
  const out: string[] = []
  let [y, m] = startISO.slice(0, 7).split("-").map(Number) as [number, number]
  const [ey, em] = endISO.slice(0, 7).split("-").map(Number) as [number, number]
  if (!y || !m || !ey || !em) return out
  while ((y < ey || (y === ey && m <= em)) && out.length < 120) {
    out.push(`${y}-${String(m).padStart(2, "0")}-01`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

export type ChannelSpendMonth = { month: string } & Record<HubChannel, number>

const emptyChannels = (): Record<HubChannel, number> =>
  Object.fromEntries(HUB_CHANNELS.map((channel) => [channel, 0])) as Record<HubChannel, number>

/**
 * The hub's monthly spend (one bucket per month of the range, in order) as
 * channel totals keyed by month. Buckets and range months line up by index.
 */
export function channelSpendByMonth(
  monthlySpend: ReadonlyArray<{ data: ReadonlyArray<{ mediaType: string; amount: number }> }>,
  startISO: string,
  endISO: string,
): ChannelSpendMonth[] {
  const months = monthKeysForRange(startISO, endISO)
  return months.map((month, index) => {
    const row = { month, ...emptyChannels() }
    for (const item of monthlySpend[index]?.data ?? []) {
      if (Number.isFinite(item.amount) && item.amount > 0) row[channelOfMediaType(item.mediaType)] += item.amount
    }
    return row
  })
}

export const totalSpend = (row: ChannelSpendMonth | undefined): number =>
  row ? HUB_CHANNELS.reduce((sum, channel) => sum + row[channel], 0) : 0

/** The route's answer: the results series and GA4 traffic by channel, per month. */
export type MediaResultsResponse = {
  /** The first active Web & search KPI with a target, else sessions (Q376). */
  results: {
    label: string
    kind: "kpi" | "sessions"
    months: { month: string; actual: number | null; target: number | null }[]
  } | null
  ga4: {
    connected: boolean
    rows: { month: string; channel: TrafficChannel; sessions: number; keyEvents: number }[]
  }
}

export type ResultsChartRow = {
  month: string
  actual: number | null
  target: number | null
  spend: number
  /** Spend over results. Null with no results. */
  costPer: number | null
}

/** One row per range month: results, target, all-channel spend and cost per result. */
export function resultsChartRows(spend: readonly ChannelSpendMonth[], results: MediaResultsResponse["results"]): ResultsChartRow[] {
  const byMonth = new Map((results?.months ?? []).map((row) => [row.month, row]))
  return spend.map((row) => {
    const result = byMonth.get(row.month)
    const actual = result?.actual ?? null
    const money = totalSpend(row)
    return {
      month: row.month,
      actual,
      target: result?.target ?? null,
      spend: money,
      costPer: actual != null && money > 0 ? cpa(money, actual) : null,
    }
  })
}

export type ChannelTableRow = {
  channel: TrafficChannel
  spend: number | null
  sessions: number
  keyEvents: number
  /** Spend over key events. Null without both. */
  costPer: number | null
}

/** The channel table for one month: paid channels in order, then Organic and other. */
export function channelTable(
  spend: ChannelSpendMonth | undefined,
  traffic: MediaResultsResponse["ga4"]["rows"],
  month: string,
): ChannelTableRow[] {
  const rows: ChannelTableRow[] = []
  for (const channel of [...HUB_CHANNELS, UNPAID_TRAFFIC] as TrafficChannel[]) {
    const hits = traffic.filter((row) => row.month === month && row.channel === channel)
    const sessions = hits.reduce((sum, row) => sum + row.sessions, 0)
    const keyEvents = hits.reduce((sum, row) => sum + row.keyEvents, 0)
    const money = channel === UNPAID_TRAFFIC ? null : (spend?.[channel] ?? 0)
    if (!(money && money > 0) && sessions === 0) continue
    rows.push({ channel, spend: money, sessions, keyEvents, costPer: money ? cpa(money, keyEvents) : null })
  }
  return rows
}

const pctChange = (from: number, to: number) => (from > 0 ? ((to - from) / from) * 100 : null)

/**
 * "What moved": rule-written notes comparing the last full month with the one
 * before (Q372). Plain sentences, no AI. Empty when there is nothing to say.
 */
export function whatMoved(input: {
  /** The last full month (YYYY-MM-01). */
  month: string
  spend: readonly ChannelSpendMonth[]
  chart: readonly ResultsChartRow[]
  resultLabel: string
  /** One result, singular: "lead" for a KPI, "session" for the sessions fallback. */
  unit: string
  traffic: MediaResultsResponse["ga4"]["rows"]
  formatMoney: (value: number) => string
  monthName: (month: string) => string
}): string[] {
  const notes: string[] = []
  const index = input.chart.findIndex((row) => row.month === input.month)
  if (index < 0) return notes
  const now = input.chart[index]
  const before = index > 0 ? input.chart[index - 1] : undefined
  const name = input.monthName(input.month)
  const label = input.resultLabel.toLowerCase()

  if (now.actual != null) {
    const vsTarget =
      now.target != null && now.target > 0
        ? now.actual >= now.target
          ? `, at or above the ${Math.round(now.target).toLocaleString("en-AU")} target`
          : `, below the ${Math.round(now.target).toLocaleString("en-AU")} target`
        : ""
    notes.push(`${name}: ${Math.round(now.actual).toLocaleString("en-AU")} ${label}${vsTarget}.`)
  }
  if (now.costPer != null && before?.costPer != null) {
    const change = pctChange(before.costPer, now.costPer)
    if (change != null && Math.abs(change) >= 10) {
      notes.push(
        `Cost per ${input.unit} ${change < 0 ? "fell" : "rose"} from ${input.formatMoney(before.costPer)} to ${input.formatMoney(now.costPer)}.`,
      )
    }
  }

  const spendNow = input.spend.find((row) => row.month === input.month)
  const spendBefore = before ? input.spend.find((row) => row.month === before.month) : undefined
  if (spendNow && spendBefore) {
    let biggest: { channel: HubChannel; change: number; delta: number } | null = null
    for (const channel of HUB_CHANNELS) {
      const change = pctChange(spendBefore[channel], spendNow[channel])
      const delta = Math.abs(spendNow[channel] - spendBefore[channel])
      if (change == null || Math.abs(change) < 20 || delta < 1000) continue
      if (!biggest || delta > biggest.delta) biggest = { channel, change, delta }
    }
    if (biggest) {
      const sessions = (month: string) =>
        input.traffic.filter((row) => row.month === month && row.channel === biggest!.channel).reduce((sum, row) => sum + row.sessions, 0)
      const trafficChange = pctChange(sessions(spendBefore.month), sessions(spendNow.month))
      const trafficNote =
        trafficChange != null && Math.abs(trafficChange) >= 5
          ? ` ${biggest.channel} sessions ${trafficChange < 0 ? "fell" : "rose"} ${Math.abs(Math.round(trafficChange))}%.`
          : ""
      notes.push(
        `${biggest.channel} planned media ${biggest.change < 0 ? "fell" : "rose"} ${Math.abs(Math.round(biggest.change))}% on the month before.${trafficNote}`,
      )
    }
  }
  return notes
}
