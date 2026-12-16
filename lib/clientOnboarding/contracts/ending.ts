/**
 * Contract end alerts (Luke 16 Dec 2026: "alerts 90 days out from contracts ending", Q746 to Q749).
 * Pure: client-safe, no database.
 *
 * Where the dates come from (`contractTerm`), the client's newest live agreement row that has them:
 * - an agreement draft AV made: startDate + termYears (last day of the term), plus rollover and
 *   rolloverDays. A rollover contract must get written notice `rolloverDays` before the end, so the
 *   date to act by is end minus rolloverDays (Q746). Past the end it has rolled over: the term moves
 *   on by the same number of years until it ends today or later (Q749).
 * - a signed copy of an older contract, uploaded with the end date typed in (Q747): endDate, and
 *   noticeDays when the contract needs notice. It does not roll forward (its term length is unknown).
 *
 * The alert (`endingDue`) runs from 90 days before the act-by date (the notice date, else the end)
 * to the end date itself.
 */

import { addDaysISO } from "@/lib/dates/civil"

import { realDay, termEnd } from "./fill"

export const ENDING_WINDOW_DAYS = 90

export type ContractTerm = {
  /** Last day of the current term. */
  endDate: string
  /** Last day to give written notice, or null when the contract simply ends. */
  decideBy: string | null
  /** True when the dates come from the term rolling over past its first end. */
  rolledOver: boolean
}

export function contractTerm(filled: unknown, today: string): ContractTerm | null {
  if (!filled || typeof filled !== "object") return null
  const f = filled as Record<string, unknown>
  const days = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 365 ? (v as number) : null)
  if (typeof f.endDate === "string" && realDay(f.endDate)) {
    const notice = days(f.noticeDays)
    return { endDate: f.endDate, decideBy: notice ? addDaysISO(f.endDate, -notice) : null, rolledOver: false }
  }
  const years = f.termYears
  if (typeof f.startDate !== "string" || !realDay(f.startDate) || !Number.isInteger(years) || (years as number) < 1 || (years as number) > 10) return null
  const rollover = f.rollover !== false
  let endDate = termEnd(f.startDate, years as number)
  let rolledOver = false
  // shortcut: at most 50 roll-forwards (150 years at 3-year terms), far past any real contract.
  for (let i = 0; rollover && endDate < today && i < 50; i++) {
    endDate = termEnd(addDaysISO(endDate, 1), years as number)
    rolledOver = true
  }
  const notice = rollover ? (days(f.rolloverDays) ?? 90) : null
  return { endDate, decideBy: notice ? addDaysISO(endDate, -notice) : null, rolledOver }
}

/** True from 90 days before the act-by date (notice date, else end) through the end date. */
export function endingDue(term: { endDate: string; decideBy: string | null }, today: string, windowDays = ENDING_WINDOW_DAYS): boolean {
  return today >= addDaysISO(term.decideBy ?? term.endDate, -windowDays) && today <= term.endDate
}

/**
 * The bell notice's target_ref: client:<id>:<what>:<end>[:<act by>]. One notice per person per ref,
 * so a contract that rolls over (a new end date) alerts again.
 */
export function endingRef(item: { clientId: number; what: "contract" | "retainer"; endDate: string; decideBy: string | null }): string {
  return `client:${item.clientId}:${item.what}:${item.endDate}${item.decideBy ? `:${item.decideBy}` : ""}`
}
