/**
 * Wall screen snapshot (wall screen discovery, D1 to D6). One aggregate JSON
 * per build, stored in screen_snapshots and served to the office TV.
 *
 * D1: client names and results show, never a dollar amount. This shape has
 * no money field by design, and `assertNoMoney` refuses any snapshot that
 * grows one. Pure module (no server-only): the screen page imports the types.
 */
import type { MediaFamily } from "@/lib/design/mediaFamilies"

export const SCREEN_SNAPSHOT_VERSION = 1 as const

type ScreenFamilyCount = { family: MediaFamily; label: string; campaigns: number }

type ScreenUpcomingCampaign = {
  client: string
  campaign: string
  /** Melbourne date, YYYY-MM-DD. */
  startDate: string
  families: string[]
}

export type ScreenPacing = {
  /** Melbourne date of the portfolio snapshot it came from. */
  asOfDate: string
  live: number
  onTrack: number
  ahead: number
  behind: number
  overPacing: number
}

export type ScreenNewsItem = {
  /** B&T or Mumbrella (D5 as changed by Luke: each one's lead story with its summary; Mi3 and AdNews have no working feed). */
  source: string
  title: string
  /** The publisher's own standfirst from the feed, cut to about two sentences; "" when none. */
  summary: string
  /** https link on the source's own site, or "". */
  link: string
  /** ISO instant. */
  publishedAt: string
  /** The story's key image (https, from the feed or the article's og:image); absent when none. */
  image?: string
}

export type ScreenNews = {
  /** ISO instant the feeds were read. */
  fetchedAt: string
  items: ScreenNewsItem[]
}

export type ScreenOptimisationPlatform = "google_ads" | "meta"

export type ScreenOptimisations = {
  /** Last day counted (Melbourne date); the 7 days end here. */
  throughDate: string
  last7Days: number
  /** The 7 days before; null when nothing was imported for them. */
  prior7Days: number | null
  byPlatform: { platform: ScreenOptimisationPlatform; label: string; changes: number }[]
  /** Busiest ad accounts in the last 7 days, most changes first. */
  topAccounts: { name: string; changes: number }[]
  /** Ad accounts with at least one change in the last 7 days. */
  accounts: number
}

export type ScreenResult = {
  client: string
  campaign: string
  /** Last 7 days, as a ratio (4.25 is 4.25x). Never the revenue or spend behind it (D1). */
  roas: number
  /** The 7 days before. */
  roasBefore: number
  /** Change on the week before, in percent. */
  changePct: number
}

export type ScreenResults = {
  /** Melbourne yesterday when computed: the last day counted. */
  asOfDate: string
  items: ScreenResult[]
}

/** One live campaign's delivery, from the campaign dashboard's own loaders. Counts and ratios only (D1). */
export type ScreenCampaignResult = {
  client: string
  campaign: string
  /** Delivered against expected to date, percent: the Pacing figure. */
  deliveredPct: number
  /** Share of the flight gone, percent. */
  timePct: number
  impressions: number
  clicks: number
  /** Clicks per impression as a fraction; null with no impressions. */
  ctr: number | null
  videoViews: number
}

export type ScreenCampaignResults = {
  /** Melbourne yesterday when computed: the last day counted. */
  asOfDate: string
  items: ScreenCampaignResult[]
}

export type ScreenCreative = {
  client: string
  campaign: string
  platform: "meta" | "tiktok"
  /** Key into creative_preview_cache; the image is served only through the device link, by position. */
  creativeKey: string
  /** Last 7 days. */
  impressions: number
}

export type ScreenCreatives = {
  /** Melbourne yesterday when picked: the last day counted. */
  asOfDate: string
  items: ScreenCreative[]
}

export type ScreenSnapshot = {
  version: typeof SCREEN_SNAPSHOT_VERSION
  /** ISO instant the snapshot was built. */
  builtAt: string
  /** Melbourne date the counts are for. */
  asOfDate: string
  live: {
    campaigns: number
    clients: number
    /** Client names with a live campaign, most campaigns first. */
    clientNames: string[]
    byFamily: ScreenFamilyCount[]
  }
  upcoming: {
    /** Campaigns starting in the next 30 days (tomorrow to today + 30). */
    campaigns: number
    /** The soonest few, for the journey line. */
    next: ScreenUpcomingCampaign[]
  }
  publishers: {
    count: number
    names: string[]
  }
  /** Null when no pacing portfolio snapshot is stored (0081 not applied, or no run yet). */
  pacing: ScreenPacing | null
  /** Industry headlines (D5). Absent on snapshots built before news shipped; null when no feed answered. */
  news?: ScreenNews | null
  /** Changes made by people in Google Ads and Meta (D4). Absent before 0156 shipped; null with nothing recent imported. */
  optimisations?: ScreenOptimisations | null
  /** Biggest ROAS lifts week on week, campaign report numbers (phase 2). Absent before it shipped. */
  results?: ScreenResults | null
  /** Campaign results: the biggest live campaigns' delivery to date. Absent before it shipped. */
  campaignResults?: ScreenCampaignResults | null
  /** Ads in market: each client's most-seen ad with a cached preview, last 7 days. Absent before it shipped. */
  creative?: ScreenCreatives | null
}

/** Keys that would mean money reached the snapshot (D1). */
const MONEY_KEY = /(cents|budget|spend|amount|revenue|cost|fee|price|invoice|billing|gross|net|media_?value|\$)/i
/** A value that looks like a dollar figure. */
const MONEY_VALUE = /(\$|\bAUD)\s?\d/i

/** True when free text (a client or campaign name) carries a dollar figure. */
export function hasDollarFigure(text: string): boolean {
  return MONEY_VALUE.test(text)
}

/** Every money-looking key or value in `value`, as JSON paths. */
export function findMoney(value: unknown, path = "$"): string[] {
  if (typeof value === "string") return MONEY_VALUE.test(value) ? [path] : []
  if (Array.isArray(value)) return value.flatMap((v, i) => findMoney(v, `${path}[${i}]`))
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...(MONEY_KEY.test(k) ? [`${path}.${k}`] : []),
      ...findMoney(v, `${path}.${k}`),
    ])
  }
  return []
}

/** Throws when a snapshot carries a money key or a dollar value (D1). */
export function assertNoMoney(snapshot: unknown): void {
  const hits = findMoney(snapshot)
  if (hits.length > 0) throw new Error(`wall screen snapshot carries money (D1): ${hits.slice(0, 5).join(", ")}`)
}
