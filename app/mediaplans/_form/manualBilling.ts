import { parseMoney } from "@/lib/money/parse"
import { applyBillingLineMode } from "@/lib/billing/applyBillingLineMode"
import { rebalanceLineOnSchedule } from "@/lib/billing/rebalanceLineOnSchedule"
import { applyCostBucketFromAutoReferenceAggregates } from "@/lib/billing/resetFromAutoReference"
import { syncLineItemMonthlyAmountAcrossAllMonthRows } from "@/lib/billing/syncLineItemAmountAcrossMonthRows"
import type { PrebillScope } from "@/lib/billing/prebillScope"
import type { BillingLineItem, BillingMonth } from "@/lib/billing/types"
import {
  applyLineAdServingPrebillToMonths,
  applyLineFeePrebillToMonths,
  applyLinePrebillToMonths,
  billingOverrideLineIdsMatch,
  clearLineOverrideMeta,
  restoreLineAdServingPrebillSnapshot,
  restoreLinePrebillSnapshot,
  sumLineFeeAcrossMonths,
  sumLineMediaAcrossMonths,
  upsertLineOverrideMeta,
  type LineOverrideMeta,
} from "@/lib/finance/manualBillingOverridesUi"
import { syncBillingMonthHeadersFromLineItems } from "@/lib/finance/resolveMbaBillingModalState"
import {
  isoMonthToScheduleMonthYear,
  scheduleMonthYearToIso,
} from "@/lib/finance/computeCampaignFinancials"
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

export type ManualBillingCellType = "media" | "fee" | "adServing" | "production" | "lineItem"

/** Media channel keys a month's `mediaCosts` starts with when a saved month has none. */
const MEDIA_COST_KEYS = [
  "search", "socialMedia", "television", "radio", "newspaper", "magazines", "ooh", "cinema",
  "digiDisplay", "digiAudio", "digiVideo", "bvod", "integration", "progDisplay", "progVideo",
  "progBvod", "progAudio", "progOoh", "influencers", "production",
] as const

/**
 * One typed cell in the billing window, on both plan pages (C-280).
 * Writes the value, keeps a line's month in step across month rows, recalculates
 * every month's totals, marks a changed line manual and, with the balancer on,
 * rebalances it against its expected media (the auto reference when there is one)
 * and its client-pays flag. Returns the new months and the schedule total.
 */
export function applyManualBillingCellEdit(args: {
  months: BillingMonth[]
  index: number
  type: ManualBillingCellType
  rawValue: string
  mediaKey?: string
  lineItemId?: string
  monthYear?: string
  scopeLines: ReadonlyArray<{ lineItemId: string; flags: { clientPaysForMedia: boolean } }>
  autoReferenceMonths?: BillingMonth[]
  balancerOn: boolean
  formatter?: Intl.NumberFormat
}): { months: BillingMonth[]; total: number } {
  const { index, type, mediaKey, lineItemId, monthYear } = args
  const formatter = args.formatter ?? money
  const copy = [...args.months]
  const numericValue = num(args.rawValue)
  const formattedValue = formatter.format(numericValue)
  const zeroCosts = () =>
    Object.fromEntries(MEDIA_COST_KEYS.map((k) => [k, formatter.format(0)])) as BillingMonth["mediaCosts"]
  let lineItemValueChanged = false

  // Grid reads from month[0]; saved state may clone line items per month, so sync all.
  if (type === "lineItem" && mediaKey && lineItemId && monthYear) {
    const monthIndex = copy.findIndex((m) => m.monthYear === monthYear)
    if (monthIndex >= 0) {
      const liKey = mediaKey as keyof NonNullable<BillingMonth["lineItems"]>
      const prevAmount =
        copy
          .map((m) =>
            (m.lineItems?.[liKey] as BillingLineItem[] | undefined)?.find((li) =>
              billingOverrideLineIdsMatch(String(li.id ?? ""), lineItemId)
            )?.monthlyAmounts?.[monthYear]
          )
          .find((v) => typeof v === "number") ?? 0
      if (prevAmount !== numericValue) lineItemValueChanged = true
      syncLineItemMonthlyAmountAcrossAllMonthRows(copy, mediaKey, lineItemId, monthYear, numericValue)
      const lineItemsForTotals =
        (copy[0]?.lineItems?.[liKey] as BillingLineItem[] | undefined) ??
        copy
          .map((m) => m.lineItems?.[liKey] as BillingLineItem[] | undefined)
          .find((a) => a && a.length > 0)
      if (lineItemsForTotals?.length) {
        const mediaTypeTotal = lineItemsForTotals.reduce(
          (sum, li) => sum + (li.monthlyAmounts[monthYear] || 0),
          0
        )
        if (!copy[monthIndex].mediaCosts) copy[monthIndex].mediaCosts = zeroCosts()
        const formattedMediaTotal = formatter.format(mediaTypeTotal)
        ;(copy[monthIndex].mediaCosts as Record<string, string>)[mediaKey] = formattedMediaTotal
        if (mediaKey === "production") copy[monthIndex].production = formattedMediaTotal
      }
    }
  }

  const month = copy[index]
  if (!month.mediaCosts) month.mediaCosts = zeroCosts()
  const costs = month.mediaCosts as Record<string, string>
  if (type === "media" && mediaKey && Object.prototype.hasOwnProperty.call(costs, mediaKey)) {
    costs[mediaKey] = formattedValue
    if (mediaKey === "production") month.production = formattedValue
  } else if (type === "fee") {
    month.feeTotal = formattedValue
  } else if (type === "adServing") {
    month.adservingTechFees = formattedValue
  } else if (type === "production") {
    month.production = formattedValue
    if (Object.prototype.hasOwnProperty.call(costs, "production")) costs.production = formattedValue
  }
  if (month.production === undefined) month.production = formatter.format(0)

  const total = recalculateManualBillingTotals(copy, formatter)

  let months =
    type === "lineItem" && lineItemId && lineItemValueChanged
      ? applyBillingLineMode(copy, lineItemId, "manual")
      : copy
  if (args.balancerOn && type === "lineItem" && lineItemId && monthYear && lineItemValueChanged) {
    const scope = args.scopeLines.find((l) => billingOverrideLineIdsMatch(l.lineItemId, lineItemId))
    const reference =
      (args.autoReferenceMonths?.length ?? 0) > 0 ? (args.autoReferenceMonths as BillingMonth[]) : months
    months = rebalanceLineOnSchedule({
      months,
      lineItemId,
      lineTotal: sumLineMediaAcrossMonths(reference, lineItemId),
      clientPaysForMedia: Boolean(scope?.flags.clientPaysForMedia),
    })
  }
  return { months, total }
}

/**
 * A cost bucket's Reset in the billing window (C-280 R3): that bucket's month
 * values come back from the auto schedule; lines and the other buckets stay.
 * Never writes into the input. Returns the new months and the schedule total.
 */
export function resetCostBucketMonths(
  months: BillingMonth[],
  autoMonths: BillingMonth[],
  costKey: BillingCostKey,
  formatter: Intl.NumberFormat = money
): { months: BillingMonth[]; total: number } {
  const next = cloneBillingMonths(months)
  applyCostBucketFromAutoReferenceAggregates(next, autoMonths, costKey, formatter)
  return { months: next, total: recalculateManualBillingTotals(next, formatter) }
}

/** How many months before the campaign start Prebill may bill into (Q352). */
const PREBILL_MONTHS_BEFORE_START = 3

function addMonths(iso: string, n: number): string {
  const [y, m] = iso.split("-").map(Number)
  const d = new Date(Date.UTC(y!, m! - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

/**
 * Months Prebill can bill a line into: up to three months before the campaign's
 * first month, then every campaign month. The campaign's first month is the
 * earliest month of the auto reference (the draft may already hold earlier ones).
 */
export function prebillMonthOptions(
  months: BillingMonth[],
  autoReferenceMonths?: BillingMonth[] | null
): { options: string[]; defaultMonth: string | undefined } {
  const campaign = (autoReferenceMonths?.length ? autoReferenceMonths : months).map((m) =>
    scheduleMonthYearToIso(m.monthYear)
  )
  if (!campaign.length) return { options: [], defaultMonth: undefined }
  const sorted = [...new Set(campaign)].sort()
  const before = Array.from({ length: PREBILL_MONTHS_BEFORE_START }, (_, i) =>
    addMonths(sorted[0]!, i - PREBILL_MONTHS_BEFORE_START)
  )
  const options = [...before, ...sorted].map(isoMonthToScheduleMonthYear)
  return { options, defaultMonth: isoMonthToScheduleMonthYear(sorted[0]!) }
}

/**
 * The draft with every month from `monthYear` up to its first month present, in
 * date order. New months bill nothing; each line's month maps gain a 0 for them.
 */
function ensurePrebillMonth(months: BillingMonth[], monthYear: string): BillingMonth[] {
  if (!months.length || months.some((m) => m.monthYear === monthYear)) return months
  const first = months.map((m) => scheduleMonthYearToIso(m.monthYear)).sort()[0]!
  const target = scheduleMonthYearToIso(monthYear)
  if (target > first) return months
  const added: string[] = []
  for (let iso = target; iso < first; iso = addMonths(iso, 1)) added.push(isoMonthToScheduleMonthYear(iso))
  const copy = cloneBillingMonths(months)
  for (const month of copy) {
    for (const items of Object.values(month.lineItems ?? {})) {
      for (const li of (items ?? []) as BillingLineItem[]) {
        for (const my of added) {
          li.monthlyAmounts = { ...(li.monthlyAmounts ?? {}), [my]: li.monthlyAmounts?.[my] ?? 0 }
          if (li.feeMonthlyAmounts) li.feeMonthlyAmounts[my] = li.feeMonthlyAmounts[my] ?? 0
          if (li.adServingMonthlyAmounts) li.adServingMonthlyAmounts[my] = li.adServingMonthlyAmounts[my] ?? 0
        }
      }
    }
  }
  const zero = money.format(0)
  const template = copy[0]!
  const fresh = added.map((monthYear) => ({
    ...cloneBillingMonths([template])[0]!,
    monthYear,
    mediaTotal: zero,
    feeTotal: zero,
    totalAmount: zero,
    adservingTechFees: zero,
    production: zero,
    mediaCosts: Object.fromEntries(Object.keys(template.mediaCosts ?? {}).map((k) => [k, zero])) as BillingMonth["mediaCosts"],
  }))
  return [...fresh, ...copy]
}

/** A Media + fee Prebill's fee months come back on uncheck, with fee headers. */
function restoreLineFeeSnapshot(months: BillingMonth[], mediaKey: string, lineItemId: string): void {
  let snapshot: Record<string, number> | undefined
  const lines: BillingLineItem[] = []
  for (const month of months) {
    const list = month.lineItems?.[mediaKey as keyof typeof month.lineItems] as BillingLineItem[] | undefined
    for (const li of list ?? []) {
      if (!billingOverrideLineIdsMatch(String(li.id ?? ""), lineItemId)) continue
      snapshot = snapshot ?? li.preBillFeeSnapshot
      lines.push(li)
    }
  }
  if (!snapshot) return
  for (const li of lines) {
    li.feeMonthlyAmounts = Object.fromEntries(months.map((m) => [m.monthYear, snapshot![m.monthYear] ?? 0]))
    li.totalFeeAmount = Object.values(li.feeMonthlyAmounts).reduce((s, v) => s + v, 0)
    li.feeBillingMode = "auto"
    li.preBillFeeSnapshot = undefined
  }
  syncBillingMonthHeadersFromLineItems(months)
}

/** Leading draft months outside the campaign (auto reference) that bill nothing on any line or header. */
function dropEmptyPrestartMonths(months: BillingMonth[], autoReferenceMonths?: BillingMonth[] | null): BillingMonth[] {
  if (!autoReferenceMonths?.length) return months
  const campaign = new Set(autoReferenceMonths.map((m) => m.monthYear))
  const billsSomething = (m: BillingMonth) =>
    Math.abs(num(m.totalAmount)) > 0.005 ||
    Object.values(m.lineItems ?? {}).some((items) =>
      ((items ?? []) as BillingLineItem[]).some((li) =>
        [li.monthlyAmounts, li.feeMonthlyAmounts, li.adServingMonthlyAmounts].some(
          (map) => Math.abs(Number(map?.[m.monthYear] ?? 0)) > 0.005
        )
      )
    )
  let start = 0
  while (start < months.length - 1 && !campaign.has(months[start]!.monthYear) && !billsSomething(months[start]!)) start++
  return start === 0 ? months : months.slice(start)
}

/**
 * Prebill one line: its whole media (and fee, for `media_and_fee` when it has
 * one) and its ad serving move to the chosen month (default: the first billed
 * month), from the auto reference when there is one. Each month keeps a
 * snapshot so unchecking can put it back.
 */
export function prebillLineMonths(args: {
  months: BillingMonth[]
  autoReferenceMonths: BillingMonth[] | null | undefined
  mediaKey: string
  lineItemId: string
  scope: PrebillScope
  /** Schedule month ("June 2026"); a month before the draft's first is added. */
  targetMonthYear?: string
}): { months: BillingMonth[]; total: number; feeMoved: boolean; adServingMoved: boolean } {
  const { mediaKey, lineItemId, scope } = args
  const copy = cloneBillingMonths(
    args.targetMonthYear ? ensurePrebillMonth(args.months, args.targetMonthYear) : args.months
  )
  const target = args.targetMonthYear ?? copy[0]?.monthYear
  const autoMonths = args.autoReferenceMonths?.length ? args.autoReferenceMonths : copy
  const lineMediaTotal = sumLineMediaAcrossMonths(autoMonths, lineItemId)
  const lineFeeTotal = sumLineFeeAcrossMonths(autoMonths, lineItemId)

  for (const month of copy) {
    const list = month.lineItems?.[mediaKey as keyof typeof month.lineItems] as BillingLineItem[] | undefined
    const li = list?.find((x) => billingOverrideLineIdsMatch(String(x.id ?? ""), lineItemId))
    if (li) li.preBillSnapshot = li.preBillSnapshot ?? { ...(li.monthlyAmounts ?? {}) }
  }
  const feeMoved = scope === "media_and_fee" && lineFeeTotal > 0.005
  if (feeMoved) {
    for (const month of copy) {
      const list = month.lineItems?.[mediaKey as keyof typeof month.lineItems] as BillingLineItem[] | undefined
      const li = list?.find((x) => billingOverrideLineIdsMatch(String(x.id ?? ""), lineItemId))
      if (li) li.preBillFeeSnapshot = li.preBillFeeSnapshot ?? { ...(li.feeMonthlyAmounts ?? {}) }
    }
  }

  applyLinePrebillToMonths(copy, mediaKey, lineItemId, lineMediaTotal, target)
  if (feeMoved) applyLineFeePrebillToMonths(copy, mediaKey, lineItemId, lineFeeTotal, target)
  // Q340: the line's ad serving always moves with its media.
  const adServingMoved = target ? applyLineAdServingPrebillToMonths(copy, mediaKey, lineItemId, target) : false

  syncBillingMonthHeadersFromLineItems(copy)
  const next = applyBillingLineMode(copy, lineItemId, "manual")
  return { months: next, total: recalculateManualBillingTotals(next), feeMoved, adServingMoved }
}

/** Uncheck Prebill on a line: its snapshot comes back. Null when the line has no snapshot. */
export function unprebillLineMonths(args: {
  months: BillingMonth[]
  mediaKey: string
  lineItemId: string
  /** When given, months before the campaign that now bill nothing are dropped. */
  autoReferenceMonths?: BillingMonth[] | null
}): { months: BillingMonth[]; total: number } | null {
  const { mediaKey, lineItemId } = args
  let copy = cloneBillingMonths(args.months)
  if (copy.length === 0 || !restoreLinePrebillSnapshot(copy, mediaKey, lineItemId)) return null
  restoreLineAdServingPrebillSnapshot(copy, mediaKey, lineItemId)
  restoreLineFeeSnapshot(copy, mediaKey, lineItemId)
  copy = dropEmptyPrestartMonths(copy, args.autoReferenceMonths)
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

/** Meta after Prebill: media is a prepayment; fee and ad serving too when they moved, else their meta goes. */
export function applyPrebillMeta(
  meta: OverrideMeta,
  lineItemId: string,
  feeMoved: boolean,
  adServingMoved = false
): void {
  upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "prepayment", dateBasis: "", component: "media" })
  if (feeMoved) {
    upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "prepayment", dateBasis: "", component: "fee" })
  } else {
    clearLineOverrideMeta(meta, lineItemId, "fee")
  }
  if (adServingMoved) {
    upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "prepayment", dateBasis: "", component: "adserving" })
  } else {
    clearLineOverrideMeta(meta, lineItemId, "adserving")
  }
}

/** Meta after unchecking Prebill: the line stays manual without the prepayment reason, so the prepay dots clear. */
export function clearPrebillMeta(meta: OverrideMeta, lineItemId: string): void {
  clearLineOverrideMeta(meta, lineItemId, "media")
  clearLineOverrideMeta(meta, lineItemId, "fee")
  clearLineOverrideMeta(meta, lineItemId, "adserving")
  upsertLineOverrideMeta(meta, lineItemId, { mode: "manual", reason: "manual", dateBasis: "", component: "media" })
}

/** What the Prebill dialog shows for one line (both plan pages). */
export type PrebillPrompt = {
  mediaKey: string
  lineItemId: string
  defaultScope: PrebillScope
  showScope: boolean
  monthOptions: string[]
  defaultMonth: string | undefined
}

/**
 * The Prebill dialog always asks for the month (Q352); it offers the media or
 * media + fee choice only when the line has a fee, preselecting the line's
 * remembered choice, else the session's last one.
 */
export function buildPrebillPrompt(args: {
  mediaKey: string
  lineItemId: string
  months: BillingMonth[]
  autoReferenceMonths: BillingMonth[] | null | undefined
  lineFeeTotal: number
  rememberedScope: PrebillScope | null | undefined
  lastScope: PrebillScope
}): PrebillPrompt {
  const { options, defaultMonth } = prebillMonthOptions(args.months, args.autoReferenceMonths)
  return {
    mediaKey: args.mediaKey,
    lineItemId: args.lineItemId,
    defaultScope: args.rememberedScope ?? args.lastScope,
    showScope: args.lineFeeTotal > 0.005,
    monthOptions: options,
    defaultMonth,
  }
}
