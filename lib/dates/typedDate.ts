import { addDays, addMonths, format, isValid, startOfMonth, subMonths } from "date-fns"

/**
 * What people type into a date field, read as a local calendar day.
 * Accepts 03/02/2027, 2027-02-03, 3/2/27, 3-2, 3.2.27, 030227, 03022027, 3 Feb 2027, Feb 3,
 * "today", "tomorrow", "+7", "+2w", "-1m". Day first, always (Australian).
 * A date with no year is the next time that day comes round, unless it fell in
 * the last 3 months (Q931). Returns null for anything it cannot read or a day
 * that does not exist (31/02).
 */
export function parseTypedDate(raw: string, today: Date = new Date()): Date | null {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ")
  if (!s) return null
  if (s === "today" || s === "t") return t
  if (s === "tomorrow") return addDays(t, 1)

  let m = s.match(/^([+-]) ?(\d{1,3}) ?([dwm]?)$/)
  if (m) {
    const n = Number(m[2]) * (m[1] === "-" ? -1 : 1)
    if (m[3] === "m") return addMonths(t, n)
    return addDays(t, m[3] === "w" ? n * 7 : n)
  }

  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) // pasted ISO
  if (m) return day(t, Number(m[3]), Number(m[2]) - 1, Number(m[1]))

  m = s.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/)
  if (m) return day(t, Number(m[1]), Number(m[2]) - 1, Number(m[3]))

  m = s.match(/^(\d{1,2}) ?[/.\- ] ?(\d{1,2})(?: ?[/.\- ] ?(\d{2}|\d{4}))?$/)
  if (m) return day(t, Number(m[1]), Number(m[2]) - 1, m[3] == null ? null : Number(m[3]))

  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,})\.?,? ?(\d{2}|\d{4})?$/)
  if (m && monthIndex(m[2]) >= 0) {
    return day(t, Number(m[1]), monthIndex(m[2]), m[3] == null ? null : Number(m[3]))
  }

  m = s.match(/^([a-z]{3,})\.? (\d{1,2})(?:st|nd|rd|th)?,? ?(\d{2}|\d{4})?$/)
  if (m && monthIndex(m[1]) >= 0) {
    return day(t, Number(m[2]), monthIndex(m[1]), m[3] == null ? null : Number(m[3]))
  }
  return null
}

/** Month only: 02/2027, 2/27, 2027-02, Feb 2027, feb 27. First of that month, or null. */
export function parseTypedMonth(raw: string): Date | null {
  const s = raw.trim().toLowerCase()
  let m = s.match(/^(\d{1,2}) ?[/.\- ] ?(\d{2}|\d{4})$/)
  if (m) return month(Number(m[2]), Number(m[1]) - 1)
  m = s.match(/^(\d{4})-(\d{1,2})$/)
  if (m) return month(Number(m[1]), Number(m[2]) - 1)
  m = s.match(/^([a-z]{3,})\.? ?(\d{2}|\d{4})$/)
  if (m && monthIndex(m[1]) >= 0) return month(Number(m[2]), monthIndex(m[1]))
  return null
}

/** How every date field shows a day: dd/MM/yyyy (Q932). */
export const formatFieldDate = (d: Date) => format(d, "dd/MM/yyyy")

/** The day read back in words under a field, so 03/02 is never taken for 2 March. */
export const formatDateWords = (d: Date) => format(d, "EEE d MMMM yyyy")

/** yyyy-MM-dd <-> local Date, for fields whose form value is a date-only string. */
export function isoToLocalDate(iso: string | null | undefined): Date | undefined {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return isValid(d) && d.getDate() === Number(m[3]) ? d : undefined
}
export const localDateToIso = (d: Date | undefined | null) => (d ? format(d, "yyyy-MM-dd") : "")

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
function monthIndex(word: string): number {
  return MONTHS.findIndex((x) => word.startsWith(x))
}

function day(today: Date, d: number, m: number, y: number | null): Date | null {
  let year: number
  if (y != null) year = y < 100 ? 2000 + y : y
  else {
    // The earliest of last, this or next year's that is not more than 3 months ago.
    const floor = subMonths(today, 3)
    const y0 = today.getFullYear()
    year = [y0 - 1, y0, y0 + 1].find((c) => new Date(c, m, d) >= floor) ?? y0 + 1
  }
  const out = new Date(year, m, d)
  return out.getFullYear() === year && out.getMonth() === m && out.getDate() === d ? out : null
}

function month(y: number, m: number): Date | null {
  if (m < 0 || m > 11) return null
  return startOfMonth(new Date(y < 100 ? 2000 + y : y, m, 1))
}
