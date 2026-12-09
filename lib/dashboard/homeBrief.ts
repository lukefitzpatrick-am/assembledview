import { campaignDateOnly } from "@/lib/dates/auFinancialYear"

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const
/** Australian financial year order, matching `getAustralianFinancialYear`. */
export const HOME_FY_MONTHS = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun"] as const

function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Live on `todayIso`: starts on or before it and ends on or after it.
 * Civil `YYYY-MM-DD` compare (C-356), never `new Date("YYYY-MM-DD")` against local bounds.
 */
export function isCampaignLiveOn(
  start: string | null | undefined,
  end: string | null | undefined,
  todayIso: string,
): boolean {
  const s = campaignDateOnly(start)
  const e = campaignDateOnly(end)
  if (!s || !e) return false
  return s <= todayIso && e >= todayIso
}

/**
 * Starts after `todayIso`, and no later than `days` after it when `days` is given.
 * A plan starting today is live, not upcoming (C-356).
 */
export function isCampaignUpcoming(
  start: string | null | undefined,
  todayIso: string,
  days?: number,
): boolean {
  const s = campaignDateOnly(start)
  if (!s || s <= todayIso) return false
  return days === undefined || s <= addIsoDays(todayIso, days)
}

/**
 * "Due to start" list: upcoming, plus a plan starting today that is not already in
 * the live list (a draft or planned plan starting today stays visible) (C-356).
 */
export function isCampaignDueToStart(
  start: string | null | undefined,
  todayIso: string,
  days: number | undefined,
  isLive: boolean,
): boolean {
  if (isCampaignUpcoming(start, todayIso, days)) return true
  return !isLive && campaignDateOnly(start) === todayIso
}

/** "12 Oct". Blank when the value is not a date. */
export function formatHomeStartDay(value: string | null | undefined): string {
  const iso = campaignDateOnly(value)
  if (!iso) return ""
  const day = Number(iso.slice(8, 10))
  const month = MONTH_SHORT[Number(iso.slice(5, 7)) - 1] ?? ""
  return `${day} ${month}`
}

export type HomeMonthBar = {
  month: string
  planned: number
  inProgress: boolean
}

/** Sum client rows from `GET /api/dashboard/global-monthly-client-spend` into FY month bars. */
export function plannedBarsFromClientMonths(
  rows: Array<{ month?: string | null; data?: Array<{ amount?: number | null }> | null }>,
  todayIso: string,
): HomeMonthBar[] {
  const monthIndex = Number(todayIso.slice(5, 7)) - 1
  const current = MONTH_SHORT[monthIndex] ?? ""
  const totals = new Map<string, number>()
  for (const row of rows) {
    const month = row.month?.trim() ?? ""
    if (!month) continue
    const amount = (row.data ?? []).reduce((sum, item) => {
      const value = item.amount
      return sum + (typeof value === "number" && Number.isFinite(value) ? value : 0)
    }, 0)
    totals.set(month, (totals.get(month) ?? 0) + amount)
  }
  return HOME_FY_MONTHS.map((month) => ({
    month,
    planned: totals.get(month) ?? 0,
    inProgress: month === current,
  }))
}

