/**
 * Civil calendar maths on strings: `YYYY-MM-DD` dates and `YYYY-MM` months.
 * A civil date has no time and no zone, so UTC arithmetic gives the calendar
 * answer with no daylight saving step. "Today" and "this month" come from
 * `./melbourne` (B49, S30).
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

/** Same acceptance as `Date.parse` on an ISO day: month 01 to 12, day 01 to 31 (31 Feb rolls on). */
const DAY_SHAPE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

function utcMillis(iso: string): number {
  if (!DAY_SHAPE.test(iso)) throw new RangeError(`Invalid date: ${iso}`)
  const [y, m, d] = iso.split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

/** `iso` moved by `days` calendar days. A malformed date throws a RangeError. */
export function addDaysISO(iso: string, days: number): string {
  return new Date(utcMillis(iso) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Whole calendar days from `fromISO` to `toISO` (negative when `toISO` is earlier). A malformed date throws a RangeError. */
export function daysBetweenISO(fromISO: string, toISO: string): number {
  return Math.round((utcMillis(toISO) - utcMillis(fromISO)) / 86_400_000)
}

/** A `Date`'s UTC calendar day as `YYYY-MM-DD` (spreadsheet dates, which are zone-free and stored as UTC). */
export function utcDateISO(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** `YYYY-MM` moved by `months` (negative goes back). */
export function addMonthsISO(month: string, months: number): string {
  const [y, m] = month.split("-").map(Number)
  const idx = y * 12 + (m - 1) + months
  return `${Math.floor(idx / 12)}-${pad2((((idx % 12) + 12) % 12) + 1)}`
}

/**
 * A `Date`'s own local calendar day as `YYYY-MM-DD` (date pickers and the
 * plan grids, which hold local-midnight `Date`s). Throws on an invalid `Date`.
 */
export function toDateOnlyString(value: Date | string | number): string {
  const date = value instanceof Date ? value : new Date(value)
  if (isNaN(date.getTime())) {
    throw new Error("Invalid date input provided to date-only helper")
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/**
 * A `YYYY-MM-DD` as a local-midnight `Date` (no zone shift), for date
 * pickers. Anything else goes to the native parser; invalid throws.
 */
export function parseDateOnlyString(value: string): Date {
  const match = ISO_DATE.exec(value)
  if (match) {
    const [, y, m, d] = match
    return new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0)
  }
  const parsed = new Date(value)
  if (isNaN(parsed.getTime())) {
    throw new Error("Invalid date string provided to date-only parser")
  }
  return parsed
}

/** True for a real calendar day `YYYY-MM-DD` (31 Feb is not one). */
export function isCivilDateISO(value: string): boolean {
  return DAY_SHAPE.test(value) && addDaysISO(value, 0) === value
}

/** Day of the week of a civil date: 0 Sunday to 6 Saturday. A malformed date throws a RangeError. */
export function weekdayISO(iso: string): number {
  return new Date(utcMillis(iso)).getUTCDay()
}

/** Last day of a `YYYY-MM` month as `YYYY-MM-DD`. */
export function monthEndISO(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

/**
 * A civil date (`YYYY-MM-DD`, or the date part of a longer string) or month
 * (`YYYY-MM`) shown in en-AU as that calendar day, whatever the viewer's zone.
 * A malformed value throws a RangeError.
 */
export function formatCivilDate(value: string, options: Intl.DateTimeFormatOptions): string {
  const iso = /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value.slice(0, 10)
  return new Date(utcMillis(iso)).toLocaleDateString("en-AU", { ...options, timeZone: "UTC" })
}
