/**
 * Data quality by source (Q452-469, Luke 15 Dec 2026): what each delivery
 * source sent, when, and whether it should have sent anything.
 *
 * Two questions are judged apart (Luke: Reddit can be quiet for 13 days):
 *   1. Did the source sync today? A sync stamp, not new rows.
 *   2. Should there be rows? A published plan line this source has served
 *      in the last 30 days is live yesterday.
 * Only a source that did not sync by its deadline AND has live lines is
 * missing. Synced with nothing live reads "Synced, nothing running".
 *
 * Pure: no Snowflake. Client-safe. The read is ./sourceArrival.server.ts.
 */
import { addDaysISO } from "@/lib/dates/civil"
import type { MelbourneParts } from "@/lib/dates/melbourne"
import { CM360_PACING_CHANNEL } from "@/lib/pacing/relabel/shared/types"

export type SourceKey =
  | "google_ads"
  | "microsoft_ads"
  | "meta"
  | "tiktok"
  | "pinterest"
  | "reddit"
  | "dv360"
  | "taboola"
  | "cm360"
  | "channel_factory"
  | "vistar"

export type SourceDef = {
  key: SourceKey
  label: string
  /** Two letters for the badge, read out with the label. */
  short: string
  via: "Fivetran" | "Email file"
  /** Minutes after Melbourne midnight the data is due (Q457: late is one hour after). */
  expectedMinutes: number
  /** Email files come on weekdays only. */
  weekdaysOnly: boolean
  /** Fivetran schema whose LAST_ALTERED stands in as the sync stamp on quiet days. */
  schema: string | null
  /** RAW.PARTNER_FILE_INGEST_LOG.SOURCE_SLUG for email sources. */
  ingestSlug: string | null
}

const FIVETRAN = (key: SourceKey, label: string, short: string, schema: string, expected = 6 * 60): SourceDef => ({
  key, label, short, via: "Fivetran", expectedMinutes: expected, weekdaysOnly: false, schema, ingestSlug: null,
})
const FILE = (key: SourceKey, label: string, short: string, slug: string): SourceDef => ({
  key, label, short, via: "Email file", expectedMinutes: 10 * 60, weekdaysOnly: true, schema: null, ingestSlug: slug,
})

export const SOURCES: readonly SourceDef[] = [
  FIVETRAN("google_ads", "Google Ads", "G", "GOOGLE_ADS"),
  FIVETRAN("microsoft_ads", "Microsoft Ads", "MS", "BINGADS"),
  FIVETRAN("meta", "Meta", "M", "FACEBOOK_ADS"),
  FIVETRAN("tiktok", "TikTok", "TT", "TIKTOK_ADS"),
  // Pinterest syncs about 07:07 (Luke, Q470): due 07:00, late after 08:00.
  FIVETRAN("pinterest", "Pinterest", "P", "PINTEREST_ADS", 7 * 60),
  FIVETRAN("reddit", "Reddit", "R", "REDDIT_ADS"),
  FIVETRAN("dv360", "DV360", "DV", "GOOGLE_DISPLAY_AND_VIDEO_360", 6 * 60 + 30),
  FIVETRAN("taboola", "Taboola", "TB", "TABOOLA", 6 * 60 + 30),
  FIVETRAN("cm360", "CM360 ad serving", "CM", "DOUBLE_CLICK_CAMPAIGN_MANAGER", 6 * 60 + 30),
  // Channel Factory's email lands about 10:05 every day, weekends too (ingest log, 15 Dec).
  { ...FILE("channel_factory", "Channel Factory", "CF", "channel-factory"), weekdaysOnly: false },
  FILE("vistar", "Vistar", "VI", "vistar"),
]

const MD5 = /^[0-9a-f]{32}$/i
const DIGITS = /^[0-9]+$/

/**
 * Which source a warehouse row came from. Same rule as SOURCE_KEY_SQL below:
 * keep the two in step. Programmatic channels are split by the platform key
 * shape: DV360 keys are md5 (FX1), Taboola keys are its numeric campaign id,
 * Channel Factory keys are the partner line name.
 */
export function sourceKeyOf(channel: string, platformEntityId: string | null | undefined): SourceKey | null {
  const pid = String(platformEntityId ?? "").trim()
  switch (channel) {
    case "Search - Google Ads":
    case "PMax - Google Ads":
    case "Shopping - Google Ads":
      return "google_ads"
    case "Search - Microsoft Ads":
      return "microsoft_ads"
    case "Social - Meta":
      return "meta"
    case "Social - TikTok":
      return "tiktok"
    case "Social - Pinterest":
      return "pinterest"
    case "Social - Reddit":
      return "reddit"
    case CM360_PACING_CHANNEL:
      return "cm360"
    case "Programmatic - OOH":
      return "vistar"
    case "Channel Factory":
      return "channel_factory"
    case "Programmatic - DV360":
      return "dv360"
    case "Programmatic - Display":
      if (MD5.test(pid)) return "dv360"
      return DIGITS.test(pid) ? "taboola" : null
    case "Programmatic - Video":
      return MD5.test(pid) ? "dv360" : "channel_factory"
    default:
      return null
  }
}

/** SQL twin of sourceKeyOf over fact alias `f` (CHANNEL, PLATFORM_LINE_ITEM_ID). */
export const SOURCE_KEY_SQL = `CASE
      WHEN f.CHANNEL IN ('Search - Google Ads', 'PMax - Google Ads', 'Shopping - Google Ads') THEN 'google_ads'
      WHEN f.CHANNEL = 'Search - Microsoft Ads' THEN 'microsoft_ads'
      WHEN f.CHANNEL = 'Social - Meta' THEN 'meta'
      WHEN f.CHANNEL = 'Social - TikTok' THEN 'tiktok'
      WHEN f.CHANNEL = 'Social - Pinterest' THEN 'pinterest'
      WHEN f.CHANNEL = 'Social - Reddit' THEN 'reddit'
      WHEN f.CHANNEL = '${CM360_PACING_CHANNEL}' THEN 'cm360'
      WHEN f.CHANNEL = 'Programmatic - OOH' THEN 'vistar'
      WHEN f.CHANNEL = 'Channel Factory' THEN 'channel_factory'
      WHEN f.CHANNEL = 'Programmatic - DV360' THEN 'dv360'
      WHEN f.CHANNEL IN ('Programmatic - Display', 'Programmatic - Video')
           AND RLIKE(TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)), '^[0-9a-fA-F]{32}$') THEN 'dv360'
      WHEN f.CHANNEL = 'Programmatic - Display'
           AND RLIKE(TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)), '^[0-9]+$') THEN 'taboola'
      WHEN f.CHANNEL = 'Programmatic - Video' THEN 'channel_factory'
    END`

export type SourceDay = {
  /** YYYY-MM-DD */
  date: string
  rows: number
  matchedRows: number
  impressions: number
  spend: number
}

export type SourceArrivalRead = {
  key: SourceKey
  days: SourceDay[]
  /** Melbourne `YYYY-MM-DD HH:MM`: newest sync seen (row stamp, schema change or file received). */
  syncedAt: string | null
  /** First sync seen today, from the daily arrival record (Q458); null before the first record. */
  firstSyncedAt?: string | null
  /** Plan lines live yesterday that this source served in the last 30 days. */
  liveLines: number
  /** Email files: names of the newest file and its status. */
  lastFile: { name: string; status: string } | null
}

export type ArrivalState =
  | "on_time"
  | "late"
  | "partial"
  | "no_rows"
  | "missing"
  | "waiting"
  | "quiet"
  | "not_expected"

export const ARRIVAL_LABEL: Record<ArrivalState, string> = {
  on_time: "On time",
  late: "Late",
  partial: "Partial",
  no_rows: "Synced, no delivery",
  missing: "Missing",
  waiting: "Not due yet",
  quiet: "Synced, nothing running",
  not_expected: "Not expected today",
}

/** Partial: yesterday's rows under half the 7-day average (Q457 rules in 02-PROCESS). */
export const PARTIAL_SHARE = 0.5
/** Late: synced more than an hour after the expected time (Q457). */
export const LATE_GRACE_MINUTES = 60

function minutesOf(stamp: string): number {
  const [, time = "00:00"] = stamp.split(" ")
  const [h, m] = time.split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

/**
 * Today's state for one source. `now` is the Melbourne wall clock;
 * `yesterday` is the day being judged. Never "missing" with no live lines:
 * a quiet source never raises the home notice or the late email.
 */
export function arrivalState(
  def: Pick<SourceDef, "expectedMinutes" | "weekdaysOnly" | "ingestSlug">,
  read: Pick<SourceArrivalRead, "syncedAt" | "liveLines" | "firstSyncedAt">,
  rowsYesterday: number,
  avg7: number,
  now: Pick<MelbourneParts, "ymd" | "hour" | "minute" | "weekday">,
): ArrivalState {
  if (def.weekdaysOnly && (now.weekday === 0 || now.weekday === 6)) return "not_expected"
  const deadline = def.expectedMinutes + LATE_GRACE_MINUTES
  const syncedToday = Boolean(read.syncedAt && read.syncedAt.slice(0, 10) === now.ymd)
  if (!syncedToday) {
    if (now.hour * 60 + now.minute <= deadline) return "waiting"
    return read.liveLines > 0 ? "missing" : "quiet"
  }
  if (rowsYesterday === 0) return read.liveLines > 0 ? "no_rows" : "quiet"
  if (avg7 > 0 && rowsYesterday < avg7 * PARTIAL_SHARE) return "partial"
  // A Fivetran schema stamp is its newest change, so a second sync later in the day would
  // read late: judge the first sync the daily record saw. Email files carry their first file.
  const first = read.firstSyncedAt ?? (def.ingestSlug ? read.syncedAt : null)
  return first && first.slice(0, 10) === now.ymd && minutesOf(first) > deadline ? "late" : "on_time"
}

/** States that count as a problem on the page counters. */
export const NEEDS_LOOK: ReadonlySet<ArrivalState> = new Set(["late", "partial", "no_rows", "missing"])

export type DayCell = "delivered" | "partial" | "none"

/** A past day in the grid: rows against the average of the days shown. Arrival times for past days come with the daily record (phase 2). */
export function dayCell(rows: number, avg: number): DayCell {
  if (rows === 0) return "none"
  return avg > 0 && rows < avg * PARTIAL_SHARE ? "partial" : "delivered"
}

export type SourceJudgement = { state: ArrivalState; rowsYesterday: number; avg7: number }

/** One source's state today, from its read: yesterday's rows against the 7 days before. Shared by the page and the daily record. */
export function judgeSource(
  def: SourceDef,
  read: SourceArrivalRead,
  now: Pick<MelbourneParts, "ymd" | "hour" | "minute" | "weekday">,
): SourceJudgement {
  const yesterday = addDaysISO(now.ymd, -1)
  const rowsYesterday = read.days.find((d) => d.date === yesterday)?.rows ?? 0
  const from = addDaysISO(yesterday, -7)
  const avg7 = read.days.filter((d) => d.date < yesterday && d.date >= from).reduce((n, d) => n + d.rows, 0) / 7
  return { state: arrivalState(def, read, rowsYesterday, avg7, now), rowsYesterday, avg7 }
}
