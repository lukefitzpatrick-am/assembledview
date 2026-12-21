/**
 * zz Previous Campaigns rule (Q490 to Q499, Luke 15 Dec 2026). Pure and
 * browser safe: who moves, why, and into which financial year folder. The
 * Graph and database side is previousCampaigns.server.ts.
 *
 * A campaign moves when it is cancelled, or when the end date on its
 * published plan version is more than 6 months ago (Q492). It goes into
 * "zz Previous Campaigns / FY<yy>", the Australian financial year of its
 * start date (Q493), keeping its folder name (Q494).
 */

export const PREVIOUS_CAMPAIGNS_NAME = "zz Previous Campaigns"
/** The description Jayco's and Boss's channel already carry. */
export const PREVIOUS_CAMPAIGNS_DESCRIPTION = "Archived campaigns from previous financial years"

export type MoveReason = "cancelled" | "ended"

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

/** "2025-08-14" -> "FY26": the Australian financial year runs 1 July to 30 June. Null for anything but a date. */
export function australianFy(ymd: string | null | undefined): string | null {
  const m = YMD.exec((ymd ?? "").trim())
  if (!m) return null
  const year = Number(m[1]) + (Number(m[2]) >= 7 ? 1 : 0)
  return `FY${String(year % 100).padStart(2, "0")}`
}

/** The same day 6 calendar months earlier, clamped to the month's last day ("2026-08-31" -> "2026-02-28"). */
export const sixMonthsBefore = (todayYmd: string) => monthsBefore(todayYmd, 6)

/** The same day `n` (1 to 12) calendar months earlier, clamped to the month's last day. */
export function monthsBefore(todayYmd: string, n: number): string {
  const m = YMD.exec(todayYmd)
  if (!m) throw new Error(`Not a date: ${todayYmd}`)
  let year = Number(m[1])
  let month = Number(m[2]) - n
  if (month < 1) {
    month += 12
    year -= 1
  }
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const day = Math.min(Number(m[3]), last)
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/**
 * Why a campaign should move today, or null. Cancelled wins. "Ended" needs a
 * published end date (Q492): a campaign with no published version only moves
 * when it is cancelled.
 */
export function moveReason(input: { status: string | null | undefined; publishedEnd: string | null | undefined }, todayYmd: string): MoveReason | null {
  if ((input.status ?? "").trim().toLowerCase() === "cancelled") return "cancelled"
  const end = (input.publishedEnd ?? "").trim()
  if (YMD.test(end) && end < sixMonthsBefore(todayYmd)) return "ended"
  return null
}

/**
 * True when a campaign's channel is due its "zz - " name (Q911-913): the end
 * date on its published plan is more than 3 months ago. Cancelled campaigns
 * are left to the move, which takes them at once.
 */
export function zzRenameDue(input: { status: string | null | undefined; publishedEnd: string | null | undefined }, todayYmd: string): boolean {
  if ((input.status ?? "").trim().toLowerCase() === "cancelled") return false
  const end = (input.publishedEnd ?? "").trim()
  return YMD.test(end) && end < monthsBefore(todayYmd, 3)
}

/** Names compared the way people read them: tabs and runs of spaces count as one space, any case. */
export function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()
  return n(a) === n(b)
}

/** Channels that belong to this MBA: named "<anything> - <mba>" or just "<mba>" (spacing and case ignored). */
export function channelsForMba<T extends { displayName: string }>(channels: readonly T[], mba: string): T[] {
  const want = mba.trim().toLowerCase()
  return channels.filter((c) => {
    const name = c.displayName.replace(/\s+/g, " ").trim().toLowerCase()
    return name === want || name.endsWith(` - ${want}`) || name.endsWith(` -${want}`)
  })
}

export const REASON_TEXT: Record<MoveReason, string> = {
  cancelled: "Cancelled",
  ended: "Ended more than 6 months ago",
}

/** The note put in front of an archived campaign channel's description, so it reads as archived in Teams' channel list (Q511). */
const ARCHIVED_NOTE = /^Archived to zz Previous Campaigns[^|]*\|\s*/

export function archivedDescription(current: string | null | undefined, fy: string): string {
  const rest = restoredDescription(current)
  return `Archived to ${PREVIOUS_CAMPAIGNS_NAME} / ${fy}${rest ? `  |  ${rest}` : ""}`.slice(0, 1024)
}

/** The description with the archived note taken off again (Move back). */
export function restoredDescription(current: string | null | undefined): string {
  return (current ?? "").replace(ARCHIVED_NOTE, "").replace(/^Archived to zz Previous Campaigns.*$/, "").trim()
}
