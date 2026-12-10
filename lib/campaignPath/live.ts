/**
 * Campaign path phase F: the live loop (step 6). Pure rules for the
 * optimisation log (Q321), the month-end card (Q323) and the client WIP view
 * (Q322). The month-end card and the WIP view only read billing: they never
 * work out an amount to bill and never change a schedule, a record or Xero.
 */
import { addMonthsISO } from "@/lib/dates/civil"
import { melbourneParts } from "@/lib/dates/melbourne"
import type { BillingState } from "@/lib/finance/billingLifecycle"
import type { DigestBand } from "@/lib/ops/digest/banding"

/** The month-end ticks; the 0154 check constraint holds the same three. */
export const MONTH_END_ITEMS = ["partner_proformas", "aa_proforma", "delivery_locked"] as const
export type MonthEndItem = (typeof MONTH_END_ITEMS)[number]

export const OPTIMISATION_TEXT_MAX = 500
export const LINE_LABEL_MAX = 200
/** Month-end cards shown: the latest months the campaign has run in. */
export const MONTH_END_MONTHS = 3

const YMD = /^\d{4}-\d{2}-\d{2}$/

export type OptimisationInput = { loggedOn: string; lineItemId: string | null; change: string; why: string }

/** The log entry as typed, or what is wrong with it. `today` is the Melbourne day. */
export function checkOptimisation(raw: Record<string, unknown> | null, today: string): { ok: true; value: OptimisationInput } | { ok: false; error: string } {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
  const loggedOn = text(raw?.loggedOn)
  const change = text(raw?.change)
  const why = text(raw?.why)
  const line = text(raw?.lineItemId)
  // A real calendar day (2027-02-31 is not).
  if (!YMD.test(loggedOn) || new Date(`${loggedOn}T00:00:00Z`).toISOString().slice(0, 10) !== loggedOn) return { ok: false, error: "Pick the date of the change." }
  if (loggedOn > today) return { ok: false, error: "The date can't be in the future." }
  if (!change) return { ok: false, error: "Say what changed." }
  if (!why) return { ok: false, error: "Say why." }
  if (change.length > OPTIMISATION_TEXT_MAX || why.length > OPTIMISATION_TEXT_MAX) {
    return { ok: false, error: `Keep each box to ${OPTIMISATION_TEXT_MAX} characters.` }
  }
  return { ok: true, value: { loggedOn, lineItemId: line || null, change, why } }
}

/** How a plan line reads in the log: channel, publisher, platform, buy type, market. */
export function lineLabel(l: { channel?: string | null; publisher?: string | null; platform?: string | null; buyType?: string | null; market?: string | null }): string {
  return [l.channel, l.publisher, l.platform, l.buyType, l.market]
    .map((v) => (v ?? "").trim())
    .filter(Boolean)
    .join(" · ")
    .slice(0, LINE_LABEL_MAX)
}

/** The latest `MONTH_END_MONTHS` months (YYYY-MM) the campaign has run in up to today, newest first. */
export function monthEndMonths(start: string | null, end: string | null, today: string): string[] {
  if (!start || !YMD.test(start.slice(0, 10))) return []
  const first = start.slice(0, 7)
  const nowMonth = today.slice(0, 7)
  const last = end && YMD.test(end.slice(0, 10)) && end.slice(0, 7) < nowMonth ? end.slice(0, 7) : nowMonth
  const out: string[] = []
  for (let m = last; m >= first && out.length < MONTH_END_MONTHS; m = addMonthsISO(m, -1)) out.push(m)
  return out
}

/** The newest file in 13 changed in the month or by the 15th of the next (Melbourne days): that month's AA proforma. */
export function proformaFound<T extends { modified: string | null; isFolder: boolean }>(files: readonly T[], month: string): T | null {
  const from = `${month}-01`
  const to = `${addMonthsISO(month, 1)}-15`
  let found: T | null = null
  for (const f of files) {
    if (f.isFolder || !f.modified) continue
    const day = melbourneParts(f.modified).ymd
    if (day >= from && day <= to && (!found || f.modified > found.modified!)) found = f
  }
  return found
}

/** One media billing record for the month, as finance holds it (total in dollars ex GST). */
export type MonthBilling = { total: number; state: BillingState }

const INVOICED: ReadonlySet<BillingState> = new Set(["sent_to_finance", "legacy_billed", "issued_outside_av", "drafted", "issued", "paid", "overdue"])

/**
 * What finance shows for a campaign's month: invoiced (sent to finance or in
 * Xero), approved, or not yet approved. No record means finance has not
 * approved it yet; it never means nothing is due.
 */
export function billingSummary(records: readonly MonthBilling[]): { state: "invoiced" | "approved" | "not_approved"; totalDollars: number } {
  const totalDollars = Math.round(records.reduce((s, r) => s + (Number.isFinite(r.total) ? r.total : 0), 0) * 100) / 100
  if (records.length > 0 && records.every((r) => INVOICED.has(r.state))) return { state: "invoiced", totalDollars }
  if (records.length > 0 && records.every((r) => r.state !== "ready")) return { state: "approved", totalDollars }
  return { state: "not_approved", totalDollars }
}

export type MonthEndMarkView = { item: MonthEndItem; markedBy: string; markedAt: string }

export const MONTH_END_LABELS: Record<MonthEndItem, string> = {
  partner_proformas: "Partner proformas in",
  aa_proforma: "AA proforma in",
  delivery_locked: "Delivery locked",
}

/** A WIP view row includes campaigns not closed or cancelled that end no more than this many days ago. */
export const WIP_ENDED_DAYS = 60

/** The digest's bands as the campaign page and the WIP view show them. */
export const BAND_LABEL: Record<DigestBand, string> = {
  "at-risk": "At risk",
  behind: "Behind",
  on: "On track",
  ahead: "Ahead",
  "no-data": "No data",
}

export const BILLING_LABEL: Record<ReturnType<typeof billingSummary>["state"], string> = {
  invoiced: "Invoiced",
  approved: "Approved, not yet sent",
  not_approved: "Not approved in Finance yet",
}

/** A fraction as a whole percent, or a dash. */
export const pct = (v: number | null) => (v == null || !Number.isFinite(v) ? "–" : `${Math.round(v * 100)}%`)
