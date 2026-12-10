/**
 * Facts for the scope document's "at a glance" box (pack 6, Q202 layout A).
 * Pure, so the PDF and tests read the same figures.
 */

import { formatAUD } from "@/lib/format/money"
import { scheduleMonthKey } from "@/lib/scopes/scopeHome"
import { formatScopeMonth } from "@/lib/scopes/scopeListHelpers"
import { BILL_SHAPES, scopeTypeLabel } from "@/lib/scopes/scopeTemplates"

export type ScopeDocInput = {
  scope_type?: string | null
  bill_shape?: string | null
  /** Saved scope (cents). */
  valued_at_cents?: number | string | null
  /** Unsaved form (dollars). */
  valued_at?: number | string | null
  cost?: Array<{ cost: number | string }> | null
  billing_schedule?: Array<{ month: string; cost: number | string }> | null
}

export type ScopeDocFacts = {
  typeLabel: string | null
  complimentary: boolean
  /** "Complimentary, valued at $4,500 + GST", or null. */
  valuedAtText: string | null
  fees: number
  /** "ex GST, monthly retainer", "ex GST, one-off project", or "valued at $4,500.00" when complimentary. */
  feesNote: string
  /** "January 2027 to March 2027" or one month, or null with no schedule. */
  runs: string | null
  /** "3 months" or null. */
  runsNote: string | null
}

const num = (v: unknown) => (typeof v === "number" ? v : parseFloat(String(v ?? ""))) || 0

export function scopeDocFacts(s: ScopeDocInput): ScopeDocFacts {
  const complimentary = s.bill_shape === "complimentary"
  const valued = s.valued_at_cents != null && s.valued_at_cents !== "" ? num(s.valued_at_cents) / 100 : num(s.valued_at)
  const fees = (s.cost ?? []).reduce((t, c) => t + num(c.cost), 0)
  const keys = (s.billing_schedule ?? [])
    .filter((r) => num(r.cost) !== 0)
    .map((r) => scheduleMonthKey(r.month))
    .filter((k): k is string => k != null)
    .sort()
  const first = keys[0]
  const last = keys[keys.length - 1]
  const months = first ? new Set(keys).size : 0
  const shape = BILL_SHAPES.find((b) => b.key === s.bill_shape)?.label
  return {
    typeLabel: scopeTypeLabel(s.scope_type),
    complimentary,
    valuedAtText: complimentary && valued > 0 ? `Complimentary, valued at ${formatAUD(valued)} + GST` : null,
    fees: complimentary ? 0 : fees,
    feesNote: complimentary ? (valued > 0 ? `valued at ${formatAUD(valued)}` : "complimentary") : shape ? `ex GST, ${shape.toLowerCase()}` : "ex GST",
    // A complimentary scope never bills (scopeMonthBilling), so it has no billed run.
    runs: !complimentary && first ? (first === last ? formatScopeMonth(first) : `${formatScopeMonth(first)} to ${formatScopeMonth(last)}`) : null,
    runsNote: !complimentary && months ? `${months} month${months === 1 ? "" : "s"} billed` : null,
  }
}

/** Standard wording (Q209): change control, and the services agreement line. */
export const SCOPE_CHANGES_TEXT =
  "Either party can ask for a change in writing. We will confirm the effect on fees and timing within 3 business days. A change only applies once both parties sign a numbered variation to this scope."

export const SCOPE_TERMS_TEXT =
  "This scope sits under the Assembled Media services agreement and terms and conditions. If they conflict, the services agreement applies."
