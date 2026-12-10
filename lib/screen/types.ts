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
  /** B&T, Mi3, AdNews or Mumbrella (D5). */
  source: string
  title: string
  /** https link on the source's own site, or "". */
  link: string
  /** ISO instant. */
  publishedAt: string
}

export type ScreenNews = {
  /** ISO instant the feeds were read. */
  fetchedAt: string
  items: ScreenNewsItem[]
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
