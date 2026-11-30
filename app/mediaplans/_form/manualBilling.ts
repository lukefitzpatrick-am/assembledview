import { parseMoney } from "@/lib/money/parse"
import { applyBillingLineMode } from "@/lib/billing/applyBillingLineMode"
import type { PrebillScope } from "@/lib/billing/prebillScope"
import type { BillingLineItem, BillingMonth } from "@/lib/billing/types"
import {
  applyLineFeePrebillToMonths,
  applyLinePrebillToMonths,
  billingOverrideLineIdsMatch,
  clearLineOverrideMeta,
  restoreLinePrebillSnapshot,
  sumLineFeeAcrossMonths,
  sumLineMediaAcrossMonths,
  upsertLineOverrideMeta,
  type LineOverrideMeta,
} from "@/lib/finance/manualBillingOverridesUi"
import { syncBillingMonthHeadersFromLineItems } from "@/lib/finance/resolveMbaBillingModalState"
import { cloneBillingMonths } from "./billingMonths"

/**
 * The billing window's draft month edits both plan pages make (S3 batch 4).
 * Each takes the draft months and returns new ones; the page keeps its own
 * state, override meta and guards.
 */

const money = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })
const num = (v: unknown) => parseMoney(v) ?? 0

export type BillingCostKey = "fee" | "adServing" | "production"

/** Each month's media and grand total from its parts, written into the months. Returns the schedule total. */
export function recalculateManualBillingTotals(months: BillingMonth[], formatter: Intl.NumberFormat = money): number {
  for (const m of months) {
    const media = Object.entries(m.mediaCosts || {}).reduce(
      (sum, [key, value]) => (key === "production" ? sum : sum + num(value)),
      0
    )
    m.mediaTotal = formatter.format(media)
    m.totalAmount = formatter.format(media + num(m.feeTotal) + num(m.adservingTechFees) + num(m.production))
  }
  return months.reduce((acc, m) => acc + num(m.totalAmount), 0)
}

/**
 * Prebill one line: its whole media (and fee, for `media_and_fee` when it has
 * one) moves to its first billed month, from the auto reference when there is
 * one. Each month keeps a snapshot so unchecking can put it back.
 */
export function prebillLineMonths(args: {
  months: BillingMonth[]
  autoReferenceMonths: BillingMonth[] | null | undefined
  mediaKey: string
  lineItemId: string
  scope: PrebillScope
}): { months: BillingMonth[]; total: number; feeMoved: boolean } {
  const { mediaKey, lineItemId, scope } = args
  const copy = cloneBillingMonths(args.months)
  const autoMonths = args.autoReferenceMonths?.length ? args.autoReferenceMonths : copy
  const lineMediaTotal = sumLineMediaAcrossMonths(autoMonths, lineItemId)
  const lineFeeTotal = sumLineFeeAcrossMonths(autoMonths, lineItemId)

  for (const month of copy) {
    const list = month.lineItems?.[mediaKey as keyof typeof month.lineItems] as BillingLineItem[] | undefined
    const li = list?.find((x) => billingOverrideLineIdsMatch(String(x.id ?? ""), lineItemId))
    if (li) li.preBillSnapshot = li.preBillSnapshot ?? { ...(li.monthlyAmounts ?? {}) }
  }

  applyLinePrebillToMonths(copy, mediaKey, lineItemId, lineMediaTotal)
  const feeMoved = scope === "media_and_fee" && lineFeeTotal > 0.005
  if (feeMoved) applyLineFeePrebillToMonths(copy, mediaKey, lineItemId, lineFeeTotal)

  syncBillingMonthHeadersFromLineItems(copy)
  const next = applyBillingLineMode(copy, lineItemId, "manual")
  return { months: next, total: recalculateManualBillingTotals(next), feeMoved }
}

/** Uncheck Prebill on a line: its snapshot comes back. Null when the line has no snapshot. */
export function unprebillLineMonths(args: {
  months: BillingMonth[]
  mediaKey: string
  lineItemId: string
}): { months: BillingMonth[]; total: number } | null {
  const { mediaKey, lineItemId } = args
  const copy = cloneBillingMonths(args.months)
  if (copy.length === 0 || !restoreLinePrebillSnapshot(copy, mediaKey, lineItemId)) return null
  for (const month of copy) {
    const list = month.lineItems?.[mediaKey as keyof typeof month.lineItems] as BillingLineItem[] | undefined
    if (!list) continue
    if (month.mediaCosts && mediaKey in month.mediaCosts) {
      const total = list.reduce((sum, li) => sum + (li.monthlyAmounts?.[month.monthYear] || 0), 0)
      ;(month.mediaCosts as Record<string, string>)[mediaKey] = money.format(total)
    }
  }
  const next = applyBillingLineMode(copy, lineItemId, "manual")
  return { months: next, total: recalculateManualBillingTotals(next) }
}

/**
 * Prebill a cost row (fee, ad serving or production): checked moves its whole
 * amount to the first month and returns the months as they were, to restore on
 * uncheck; unchecked restores them when the snapshot still fits.
 */
export function costPrebillMonths(args: {
  months: BillingMonth[]
  costKey: BillingCostKey
  checked: boolean
  snapshot: string[] | undefined
}): { months: BillingMonth[]; total: number; snapshot: string[] | undefined } {
  const { costKey, checked, snapshot } = args
  const copy = cloneBillingMonths(args.months)
  const get = (m: BillingMonth) =>
    (costKey === "fee" ? m.feeTotal : costKey === "adServing" ? m.adservingTechFees : m.production) || "$0.00"
  const set = (m: BillingMonth, v: string) => {
    if (costKey === "fee") m.feeTotal = v
    else if (costKey === "adServing") m.adservingTechFees = v
    else {
      m.production = v
      if (m.mediaCosts?.production !== undefined) m.mediaCosts.production = v
    }
  }
  let nextSnapshot: string[] | undefined
  if (checked) {
    nextSnapshot = copy.map(get)
    const total = copy.reduce((acc, m) => acc + num(get(m)), 0)
    copy.forEach((m, i) => set(m, money.format(i === 0 ? total : 0)))
  } else if (snapshot && snapshot.length === copy.length) {
    copy.forEach((m, i) => set(m, snapshot[i] ?? money.format(0)))
  }
  return { months: copy, total: recalculateManualBillingTotals(copy), snapshot: nextSnapshot }
}

type OverrideMeta = Map<string, LineOverrideMeta[]>

/** Meta after Prebill: media is a prepayment; fee too when it moved, else the fee meta goes. */
export function applyPrebillMeta(meta: OverrideMeta, lineItemId: string, feeMoved: boolean): void {
  upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "prepayment", dateBasis: "", component: "media" })
  if (feeMoved) {
    upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "prepayment", dateBasis: "", component: "fee" })
  } else {
    clearLineOverrideMeta(meta, lineItemId, "fee")
  }
}

/** Meta after unchecking Prebill: the line stays manual without the prepayment reason, so the prepay dots clear. */
export function clearPrebillMeta(meta: OverrideMeta, lineItemId: string): void {
  clearLineOverrideMeta(meta, lineItemId, "media")
  clearLineOverrideMeta(meta, lineItemId, "fee")
  upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "manual", dateBasis: "", component: "media" })
}
