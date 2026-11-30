import { monthExGstFromScheduleEntry } from "@/lib/finance/computeBillableAlignedMbaTotal"
import { computeCampaignFinancialsFromVersion } from "@/lib/finance/computeCampaignFinancialsFromVersion"
import { toCents } from "@/lib/money"
import { budgetUsedPct } from "@/lib/money/rates"

/** Rounding between keyed Xero invoices and the plan; the $1 the Xero match and clearance use. */
const ABOVE_PLAN_TOLERANCE_CENTS = 100

/**
 * S14 A: how much of a record about to go to Xero is above plan, integer cents.
 * Two checks, both for the record's MBA:
 * - the month: already billed this month plus this record, against what the
 *   plan bills this month (the S12 billing-month function);
 * - the campaign: already billed in every month plus this record, against what
 *   the plan bills in total.
 * Billed is sent invoices (`billedSentSql`, C-399). Over the tolerance, the
 * larger excess is above plan, capped at the record itself; else 0.
 */
export function centsAbovePlan(x: {
  toBillCents: number
  planMonthCents: number
  planTotalCents: number
  billedMonthCents: number
  billedTotalCents: number
}): number {
  const over = Math.max(
    x.billedMonthCents + x.toBillCents - x.planMonthCents,
    x.billedTotalCents + x.toBillCents - x.planTotalCents,
  )
  // A $0 or credit record never adds to the bill, so it is never above plan.
  return over > ABOVE_PLAN_TOLERANCE_CENTS ? Math.max(0, Math.min(over, x.toBillCents)) : 0
}

/** What the plan bills over every month: the billing-month function's month total, summed. */
export function planBillingTotalCents(version: Record<string, unknown>): number {
  const schedule = computeCampaignFinancialsFromVersion(version)?.billingSchedule ?? []
  return schedule.reduce(
    (sum, entry) => sum + toCents(monthExGstFromScheduleEntry(entry as unknown as Record<string, unknown>)),
    0,
  )
}

export type AbovePlanReason = { reason: string; coversCents: number; byName: string | null; at: string }

export type AbovePlanHold = {
  invoiceKey: string
  persistedId: number
  clientName: string
  mbaNumber: string
  billingMonth: string
  toBillCents: number
  planMonthCents: number
  planTotalCents: number
  billedMonthCents: number
  billedTotalCents: number
  abovePlanCents: number
  /** The latest reason, when it no longer covers the amount above plan. */
  reason: AbovePlanReason | null
}

export type InvoicedOfPlan = {
  invoiced_cents: number
  plan_total_cents: number
  /** Whole percent of the plan invoiced; null with no plan total. */
  invoiced_pct: number | null
  /** Invoiced beyond the plan total, over the $1 tolerance; else 0. */
  above_plan_cents: number
}

/** Codex work view (billing option A): sent invoices so far against the published plan's billing total. */
export function invoicedOfPlan(invoicedCents: number, planTotalCents: number): InvoicedOfPlan {
  const over = invoicedCents - planTotalCents
  return {
    invoiced_cents: invoicedCents,
    plan_total_cents: planTotalCents,
    invoiced_pct: planTotalCents > 0 ? Math.round(budgetUsedPct(invoicedCents, planTotalCents)) : null,
    above_plan_cents: over > ABOVE_PLAN_TOLERANCE_CENTS ? over : 0,
  }
}

/** What the work view's billing read returns for one MBA. */
export type MbaInvoicedView = { mba_number: string; published: false } | ({ mba_number: string; published: true } & InvoicedOfPlan)
