/**
 * Media retainer schedule (R1, Q243-250, Q736). Pure: shared by the server readers and the browser.
 * - A retainer bills whole months from `startMonth` through `endMonth` (inclusive; null = open).
 * - Monthly bills every month; quarterly and annual bill in the start month and every 3 or 12 months after.
 * - Each billing period bills the dated amount in force that month (latest `fromMonth` on or before it,
 *   then the latest made), less the part held at risk for the performance payment (Q250).
 * - Amounts are cents per billing period, ex GST. An archived retainer bills nothing.
 */
import { addDaysISO, addMonthsISO } from "@/lib/dates/civil"
import { toPeriodMonthKey } from "@/lib/finance/periods/monthKey"

export type RetainerFrequency = "monthly" | "quarterly" | "annual"

export const RETAINER_FREQUENCY_MONTHS: Record<RetainerFrequency, number> = { monthly: 1, quarterly: 3, annual: 12 }

export type RetainerAmount = {
  /** YYYY-MM */
  fromMonth: string
  amountCents: number
  atRiskCents: number
  /** Order of making, for two amounts from the same month (the later wins). */
  id: number
}

export type RetainerRecord = {
  id: number
  clientId: number
  label: string
  /** YYYY-MM */
  startMonth: string
  /** YYYY-MM, inclusive; null = no end. */
  endMonth: string | null
  billingFrequency: RetainerFrequency
  archived: boolean
  amounts: RetainerAmount[]
}

const monthIndex = (key: string) => {
  const [y, m] = key.split("-").map(Number)
  return y * 12 + (m - 1)
}

/** The amount row in force for a month, or null before the first one. */
export function retainerAmountForMonth(r: RetainerRecord, month: string): RetainerAmount | null {
  const at = monthIndex(month)
  let best: RetainerAmount | null = null
  for (const a of r.amounts) {
    const from = monthIndex(a.fromMonth)
    if (from > at) continue
    if (!best || from > monthIndex(best.fromMonth) || (from === monthIndex(best.fromMonth) && a.id > best.id)) best = a
  }
  return best
}

/** True when the retainer makes an invoice in this month (live, and a billing month for its frequency). */
export function retainerBillsInMonth(r: RetainerRecord, month: string): boolean {
  // An archived retainer keeps the months it billed up to its end month (set at archive); with no end it never billed.
  if (r.archived && !r.endMonth) return false
  const at = monthIndex(month)
  const start = monthIndex(r.startMonth)
  if (at < start) return false
  if (r.endMonth && at > monthIndex(r.endMonth)) return false
  return (at - start) % RETAINER_FREQUENCY_MONTHS[r.billingFrequency] === 0
}

/** Cents billed in this month (the paid part), 0 when it does not bill. */
export function retainerBilledCents(r: RetainerRecord, monthInput: string): number {
  const month = toPeriodMonthKey(monthInput)
  if (!retainerBillsInMonth(r, month)) return 0
  const a = retainerAmountForMonth(r, month)
  return a ? Math.max(0, a.amountCents - a.atRiskCents) : 0
}

/** The amount a month, in dollars, in force in that month (quarter / 3, year / 12); for the contract card. */
export function retainerMonthlyDollars(r: RetainerRecord, monthInput: string): number {
  const a = retainerAmountForMonth(r, toPeriodMonthKey(monthInput))
  return a ? Math.round(a.amountCents / RETAINER_FREQUENCY_MONTHS[r.billingFrequency]) / 100 : 0
}

/** Last day of the end month, and the notice date when there is a notice period; null with no end. */
export function retainerEnding(endMonth: string | null, noticeDays: number | null): { endDate: string; decideBy: string | null } | null {
  if (!endMonth) return null
  const endDate = addDaysISO(`${addMonthsISO(endMonth, 1)}-01`, -1)
  return { endDate, decideBy: noticeDays && noticeDays > 0 ? addDaysISO(endDate, -noticeDays) : null }
}
