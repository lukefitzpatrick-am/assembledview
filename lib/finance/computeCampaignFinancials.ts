/**
 * Pure campaign financials engine (Phase 2).
 *
 * Uses existing primitives only:
 * - {@link computeBurstAmounts} for media/fee/nett (budgetIncludesFees + clientPays)
 * - {@link computeDeliverableFromMedia} / {@link roundDeliverables} for deliverables
 * - {@link computeBillingAndDeliveryMonths} for month schedules
 * - {@link addGst} for GST
 * - {@link validateBillableEqualsMba} for the billable≠MBA gate
 */

import { computeBillingAndDeliveryMonths } from "@/lib/billing/computeSchedule"
import { prorateAcrossMonths } from "@/lib/billing/prorateAcrossMonths"
import type { BillingBurst, BillingMonth } from "@/lib/billing/types"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import { coerceBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { computeBurstAmounts } from "@/lib/mediaplan/burstAmounts"
import { extraFeeCentsByMonth, type ExtraFeesInput } from "@/lib/mediaplan/extraFees"
import {
  coerceBuyTypeWithDevWarn,
  computeDeliverableFromMedia,
  roundDeliverables,
  type BuyType,
} from "@/lib/mediaplan/deliverableBudget"
import { formatAUD, parseMoneyInput, roundMoney2 } from "@/lib/format/money"
import { fromCents, parseMoney, sumCents, toCents } from "@/lib/money"
import {
  adServingMonthlyAmountsForLine,
  attachScheduleLineDetail,
  type AttachScheduleLineDetailOpts,
  type ScheduleLineDetailSource,
} from "@/lib/finance/attachScheduleLineDetail"
import { addGst } from "@/lib/finance/gst"
import { monthExGstFromScheduleEntry } from "@/lib/finance/computeBillableAlignedMbaTotal"
import { validateBillableEqualsMba } from "@/lib/finance/validateBillableEqualsMba"
import { CLIENT_FEE_FIELD_BY_MEDIA } from "@/lib/finance/clientFeeChannels"
import type {
  BillingOverride,
  CampaignFinancials,
  ClientFeeField,
  DeliveryVsBillingDelta,
  FeeLoading,
  FeeOverride,
  LineItemInput,
  MbaScopeTotals,
  MonthAmount,
  PerLineResult,
} from "@/lib/finance/campaignFinancials.types"

const SCHEDULE_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/
const SCHEDULE_MONTH_YEAR_RE = /^([A-Za-z]+)\s+(\d{4})$/

/**
 * Convert billing_overrides ISO month (`2026-06`) to schedule `monthYear` (`June 2026`).
 * Idempotent for values already in schedule form.
 */
export function isoMonthToScheduleMonthYear(month: string): string {
  const raw = String(month ?? "").trim()
  if (!raw) return raw
  const iso = ISO_MONTH_RE.exec(raw)
  if (iso) {
    const year = Number(iso[1])
    const monthNum = Number(iso[2])
    if (!Number.isFinite(year) || monthNum < 1 || monthNum > 12) return raw
    return `${SCHEDULE_MONTH_NAMES[monthNum - 1]} ${year}`
  }
  const schedule = SCHEDULE_MONTH_YEAR_RE.exec(raw)
  if (schedule) {
    const name = schedule[1]!
    const year = schedule[2]!
    const idx = SCHEDULE_MONTH_NAMES.findIndex(
      (n) => n.toLowerCase() === name.toLowerCase()
    )
    if (idx >= 0) return `${SCHEDULE_MONTH_NAMES[idx]} ${year}`
  }
  return raw
}

/**
 * Convert schedule `monthYear` (`June 2026`) to ISO month (`2026-06`).
 * Idempotent for values already in ISO form.
 */
export function scheduleMonthYearToIso(monthYear: string): string {
  const raw = String(monthYear ?? "").trim()
  if (!raw) return raw
  if (ISO_MONTH_RE.test(raw)) return raw
  const schedule = SCHEDULE_MONTH_YEAR_RE.exec(raw)
  if (!schedule) return raw
  const name = schedule[1]!
  const year = schedule[2]!
  const idx = SCHEDULE_MONTH_NAMES.findIndex(
    (n) => n.toLowerCase() === name.toLowerCase()
  )
  if (idx < 0) return raw
  return `${year}-${String(idx + 1).padStart(2, "0")}`
}

/** Schedule media-type keys accepted by {@link computeBillingAndDeliveryMonths}. */
export type ScheduleMediaTypeKey =
  | "search"
  | "socialMedia"
  | "progAudio"
  | "cinema"
  | "digiAudio"
  | "digiDisplay"
  | "digiVideo"
  | "progDisplay"
  | "progVideo"
  | "progBvod"
  | "progOoh"
  | "television"
  | "radio"
  | "newspaper"
  | "magazines"
  | "ooh"
  | "bvod"
  | "integration"
  | "influencers"
  | "production"

export type ComputeCampaignFinancialsOpts = {
  campaignStart?: Date
  campaignEnd?: Date
  adservaudio?: number
  getRateForMediaType?: (mediaType: string) => number
  /** Passed through to schedule compute (parity with editor); unused numerically. */
  isManualBilling?: boolean
  /**
   * When set to a proper subset of campaign months, MBA + billingSchedule shrink to
   * those months while deliverySchedule stays full-campaign.
   */
  selectedMonthYears?: readonly string[]
  /**
   * `one_net_media` for planned deliverables (C-417). Unset reads the browser
   * switch snapshot, as the editor does. A server caller passes
   * `DeliveryFlags.oneNetMedia`.
   */
  oneNetMedia?: boolean
  /** Plan extra fees (Q1006): added into the month fee totals and the MBA fee, never onto a line. */
  /** Extra fees (I-591), spread over the version's campaign months. */
  extraFees?: ExtraFeesInput
}

type ResolvedLine = {
  input: LineItemInput
  feePct: number
  scheduleMediaType: ScheduleMediaTypeKey
  excluded: boolean
  clientPaysForMedia: boolean
  budgetIncludesFees: boolean
  media: number
  /** Effective fee (override sum when feeOverride is manual; else calculated). */
  fee: number
  /** Calculated agency fee before any fee override. */
  calculatedFee: number
  nett: number
  deliverables: number
  deliveryMonths: MonthAmount[]
  billingMonths: MonthAmount[]
  /** Billing fee months after fee override (schedule monthYear keys); empty when auto. */
  feeBillingMonths: MonthAmount[]
  /** Billing ad serving months after a Prebill move (schedule monthYear keys); empty when auto. */
  adServingBillingMonths: MonthAmount[]
  bursts: BillingBurst[]
  billingOverride?: BillingOverride
  feeOverride?: FeeOverride
}

const MEDIA_TYPE_ALIASES: Record<string, ScheduleMediaTypeKey> = {
  television: "television",
  tv: "television",
  radio: "radio",
  newspaper: "newspaper",
  newspapers: "newspaper",
  magazine: "magazines",
  magazines: "magazines",
  ooh: "ooh",
  cinema: "cinema",
  digidisplay: "digiDisplay",
  digitaldisplay: "digiDisplay",
  digiaudio: "digiAudio",
  digitalaudio: "digiAudio",
  digivideo: "digiVideo",
  digitalvideo: "digiVideo",
  bvod: "bvod",
  digibvod: "bvod",
  digitalbvod: "bvod",
  integration: "integration",
  integrations: "integration",
  search: "search",
  social: "socialMedia",
  socialmedia: "socialMedia",
  progdisplay: "progDisplay",
  programmaticdisplay: "progDisplay",
  progvideo: "progVideo",
  programmaticvideo: "progVideo",
  progbvod: "progBvod",
  programmaticbvod: "progBvod",
  progaudio: "progAudio",
  programmaticaudio: "progAudio",
  progooh: "progOoh",
  programmaticooh: "progOoh",
  influencers: "influencers",
  contentcreator: "influencers",
  production: "production",
}

/** From CLIENT_FEE_CHANNELS (B22). The type checks every schedule key has a field. */
const FEE_FIELD_BY_MEDIA: Record<ScheduleMediaTypeKey, ClientFeeField> = CLIENT_FEE_FIELD_BY_MEDIA

function normaliseToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, "")
}

/**
 * Map free-form media type strings to schedule keys.
 * Unknown types return `null` (C-9) — callers must not silently inherit search fees.
 */
export function normaliseScheduleMediaType(
  mediaType: string
): ScheduleMediaTypeKey | null {
  return MEDIA_TYPE_ALIASES[normaliseToken(mediaType)] ?? null
}

export function resolveFeePctFromFeeLoading(
  mediaType: string,
  feeLoading: FeeLoading
): number {
  const scheduleKey = normaliseScheduleMediaType(mediaType)
  if (scheduleKey == null) {
    console.warn(
      `[builder-issue] unknown media type "${mediaType}" — excluded from fee resolution (C-9)`
    )
    return 0
  }
  // REVIEW: ProductionContainer hardcodes feePct={0}. Do not bill production from
  // feecontentcreator (that field is the Influencers content-fee fallback only).
  if (scheduleKey === "production") {
    return 0
  }
  const primary = FEE_FIELD_BY_MEDIA[scheduleKey]
  const primaryVal = feeLoading[primary]
  if (typeof primaryVal === "number" && Number.isFinite(primaryVal)) {
    return primaryVal
  }
  // Integration: absent feeintegration => 0% (same as traditional channels). No
  // feecontentcreator fallback.
  // Influencers: all clients inherit feecontentcreator when feeinfluencers is absent.
  if (scheduleKey === "influencers") {
    const fallback = feeLoading.feecontentcreator
    if (typeof fallback === "number" && Number.isFinite(fallback)) return fallback
  }
  return 0
}

function resolveLineFeePct(line: LineItemInput, feeLoading: FeeLoading): number {
  if (typeof line.feePct === "number" && Number.isFinite(line.feePct)) {
    return line.feePct
  }
  return resolveFeePctFromFeeLoading(line.mediaType, feeLoading)
}

function toDate(value: string | Date | undefined, fallback: Date): Date {
  return coerceBurstDateLocal(value) ?? fallback
}

function parseAmount(value: unknown): number {
  return parseMoney(value) ?? 0
}

function moneyMapToMonthAmounts(shares: Record<string, number>): MonthAmount[] {
  return Object.entries(shares)
    .filter(([, amount]) => Math.abs(amount) > 1e-9)
    .map(([month, amount]) => ({ month, amount: roundMoney2(amount) }))
    .sort((a, b) => a.month.localeCompare(b.month))
}

function reformatMoney(value: number): string {
  return formatAUD(roundMoney2(value))
}

function parseMonthMoney(value: string | undefined): number {
  return roundMoney2(parseMoneyInput(value ?? 0) ?? 0)
}

function adjustBillingMonthFee(month: BillingMonth, delta: number): BillingMonth {
  if (Math.abs(delta) < 1e-9) return month
  const mediaTotal = parseMonthMoney(month.mediaTotal)
  const feeTotal = parseMonthMoney(month.feeTotal) + delta
  const adServing = parseMonthMoney(month.adservingTechFees)
  const production = parseMonthMoney(month.production)
  return {
    ...month,
    feeTotal: reformatMoney(feeTotal),
    totalAmount: reformatMoney(mediaTotal + feeTotal + adServing + production),
  }
}

/** Add extra fees (ISO month to cents) into each month's fee; a month outside the schedule is appended. */
function applyExtraFees(months: BillingMonth[], byMonth: ReadonlyMap<string, number>): BillingMonth[] {
  if (byMonth.size === 0) return months
  const out = [...months]
  for (const [iso, cents] of byMonth) {
    const monthYear = isoMonthToScheduleMonthYear(iso)
    let i = out.findIndex((m) => m.monthYear === monthYear)
    if (i < 0) i = out.push(emptyBillingMonth(monthYear)) - 1
    const dollars = fromCents(cents)
    const month = adjustBillingMonthFee(out[i]!, dollars)
    out[i] = { ...month, extraFees: reformatMoney(parseMonthMoney(month.extraFees) + dollars) }
  }
  return sortBillingMonths(out)
}

/** The extra fees inside these months' fee totals. */
function extraFeesInMonths(months: readonly BillingMonth[]): number {
  return dollarsFromLineCents(months.map((m) => parseMonthMoney(m.extraFees)))
}

function adjustBillingMonthAdServing(month: BillingMonth, delta: number): BillingMonth {
  if (Math.abs(delta) < 1e-9) return month
  const mediaTotal = parseMonthMoney(month.mediaTotal)
  const feeTotal = parseMonthMoney(month.feeTotal)
  const adServing = parseMonthMoney(month.adservingTechFees) + delta
  const production = parseMonthMoney(month.production)
  return {
    ...month,
    adservingTechFees: reformatMoney(adServing),
    totalAmount: reformatMoney(mediaTotal + feeTotal + adServing + production),
  }
}

/** Override months outside the campaign span are appended; put every month back in date order. */
function sortBillingMonths(months: BillingMonth[]): BillingMonth[] {
  return [...months].sort((a, b) =>
    scheduleMonthYearToIso(a.monthYear).localeCompare(scheduleMonthYearToIso(b.monthYear))
  )
}

function emptyBillingMonth(monthYear: string): BillingMonth {
  return {
    monthYear,
    mediaTotal: reformatMoney(0),
    feeTotal: reformatMoney(0),
    totalAmount: reformatMoney(0),
    adservingTechFees: reformatMoney(0),
    production: reformatMoney(0),
    mediaCosts: {
      search: reformatMoney(0),
      socialMedia: reformatMoney(0),
      television: reformatMoney(0),
      radio: reformatMoney(0),
      newspaper: reformatMoney(0),
      magazines: reformatMoney(0),
      ooh: reformatMoney(0),
      cinema: reformatMoney(0),
      digiDisplay: reformatMoney(0),
      digiAudio: reformatMoney(0),
      digiVideo: reformatMoney(0),
      bvod: reformatMoney(0),
      integration: reformatMoney(0),
      progDisplay: reformatMoney(0),
      progVideo: reformatMoney(0),
      progBvod: reformatMoney(0),
      progAudio: reformatMoney(0),
      progOoh: reformatMoney(0),
      influencers: reformatMoney(0),
      production: reformatMoney(0),
    },
  }
}

function adjustBillingMonthMedia(
  month: BillingMonth,
  mediaType: ScheduleMediaTypeKey,
  delta: number
): BillingMonth {
  if (Math.abs(delta) < 1e-9) return month
  const mediaTotal = parseMonthMoney(month.mediaTotal) + delta
  const feeTotal = parseMonthMoney(month.feeTotal)
  const adServing = parseMonthMoney(month.adservingTechFees)
  const production = parseMonthMoney(month.production)
  const mediaCosts = { ...month.mediaCosts }
  const prev = parseMonthMoney(mediaCosts[mediaType as keyof typeof mediaCosts])
  ;(mediaCosts as Record<string, string>)[mediaType] = reformatMoney(prev + delta)
  return {
    ...month,
    mediaTotal: reformatMoney(mediaTotal),
    mediaCosts,
    totalAmount: reformatMoney(mediaTotal + feeTotal + adServing + production),
  }
}

function campaignDateBounds(
  lineItems: LineItemInput[],
  opts?: ComputeCampaignFinancialsOpts
): { start: Date; end: Date } {
  let minMs = Number.POSITIVE_INFINITY
  let maxMs = Number.NEGATIVE_INFINITY
  for (const line of lineItems) {
    for (const burst of line.bursts ?? []) {
      const s = toDate(burst.startDate, new Date(NaN)).getTime()
      const e = toDate(burst.endDate, new Date(NaN)).getTime()
      if (Number.isFinite(s)) minMs = Math.min(minMs, s)
      if (Number.isFinite(e)) maxMs = Math.max(maxMs, e)
    }
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) {
    // No burst dates: the current Melbourne month (B49, S9; was the host month, UTC on the server).
    const [y, m] = getMelbourneMonthISO().split("-").map(Number)
    const start = opts?.campaignStart ?? new Date(y, m - 1, 1)
    const end = opts?.campaignEnd ?? new Date(y, m, 0)
    return { start, end }
  }
  // Q942: campaign dates widen to every burst, so a burst outside them is billed whole.
  const start = opts?.campaignStart && opts.campaignStart.getTime() <= minMs ? opts.campaignStart : new Date(minMs)
  const end = opts?.campaignEnd && opts.campaignEnd.getTime() >= maxMs ? opts.campaignEnd : new Date(maxMs)
  return { start, end }
}

function resolveBurstBudgets(line: LineItemInput): number[] {
  const bursts = line.bursts ?? []
  if (bursts.length === 0) {
    return [Number.isFinite(line.enteredAmount) ? line.enteredAmount : 0]
  }
  const budgets = bursts.map((b) => parseAmount(b.budget))
  const sum = budgets.reduce((a, b) => a + b, 0)
  if (sum > 0) return budgets
  // No burst budgets — allocate line enteredAmount evenly across bursts.
  const n = bursts.length
  const each = n > 0 ? (Number.isFinite(line.enteredAmount) ? line.enteredAmount : 0) / n : 0
  return bursts.map(() => each)
}

function computeLineDeliverables(
  line: LineItemInput,
  feePct: number,
  burstBudgets: number[],
  oneNetMedia: boolean | undefined
): number {
  const buyType = coerceBuyTypeWithDevWarn(line.buyType, "computeCampaignFinancials")
  const buyTypeLower = String(line.buyType || "").toLowerCase()

  if (buyTypeLower === "bonus" || buyTypeLower === "package_inclusions") {
    if (typeof line.deliverablesManual === "number" && Number.isFinite(line.deliverablesManual)) {
      return roundDeliverables(buyType, line.deliverablesManual)
    }
    let manual = 0
    for (const burst of line.bursts ?? []) {
      const fromBurst =
        typeof burst.deliverables === "number" && Number.isFinite(burst.deliverables)
          ? burst.deliverables
          : typeof burst.calculatedValue === "number" && Number.isFinite(burst.calculatedValue)
            ? burst.calculatedValue
            : 0
      manual += fromBurst
    }
    return roundDeliverables(buyType, manual)
  }

  const bursts = line.bursts ?? []
  if (bursts.length === 0) {
    const unitRate = Number.isFinite(line.rate) && line.rate !== 0 ? line.rate : 0
    const raw = computeDeliverableFromMedia({
      buyType,
      rawBudget: Number.isFinite(line.enteredAmount) ? line.enteredAmount : 0,
      buyAmount: unitRate,
      budgetIncludesFees: line.budgetIncludesFees,
      feePct,
      oneNetMedia,
    })
    return Number.isNaN(raw) ? 0 : roundDeliverables(buyType, raw)
  }

  let total = 0
  for (let i = 0; i < bursts.length; i++) {
    const burst = bursts[i]!
    const unitRate =
      parseAmount(burst.buyAmount) ||
      (Number.isFinite(line.rate) ? line.rate : 0) ||
      0
    const raw = computeDeliverableFromMedia({
      buyType,
      rawBudget: burstBudgets[i] ?? 0,
      buyAmount: unitRate,
      budgetIncludesFees: line.budgetIncludesFees,
      feePct,
      oneNetMedia,
    })
    if (!Number.isNaN(raw)) {
      total += roundDeliverables(buyType, raw)
    }
  }
  return total
}

function buildResolvedLine(
  line: LineItemInput,
  feeLoading: FeeLoading,
  campaignStart: Date,
  campaignEnd: Date,
  monthKeys: string[],
  oneNetMedia: boolean | undefined
): ResolvedLine {
  const feePct = resolveLineFeePct(line, feeLoading)
  const resolvedMediaType = normaliseScheduleMediaType(line.mediaType)
  if (resolvedMediaType == null) {
    console.warn(
      `[builder-issue] unknown media type "${line.mediaType}" on line ${line.lineItemId} — schedule bucket falls back to search; fee resolution excluded (C-9)`
    )
  }
  // Last-resort schedule bucket only — fee % already excluded via resolveFeePctFromFeeLoading.
  const scheduleMediaType: ScheduleMediaTypeKey = resolvedMediaType ?? "search"
  const excluded = line.approval === "excluded"
  const clientPaysForMedia = Boolean(line.clientPaysForMedia)
  const budgetIncludesFees = Boolean(line.budgetIncludesFees)
  const buyType = String(line.buyType || "")
  const burstBudgets = resolveBurstBudgets(line)
  const sourceBursts =
    line.bursts && line.bursts.length > 0
      ? line.bursts
      : [
          {
            startDate: campaignStart,
            endDate: campaignEnd,
            budget: line.enteredAmount,
            buyAmount: line.rate,
          },
        ]

  let media = 0
  let fee = 0
  let nett = 0
  const billingBursts: BillingBurst[] = []
  const deliveryShares: Record<string, number> = {}
  const billingShares: Record<string, number> = {}

  for (let i = 0; i < sourceBursts.length; i++) {
    const burst = sourceBursts[i]!
    const rawBudget = burstBudgets[i] ?? parseAmount(burst.budget)
    const amounts = computeBurstAmounts({
      rawBudget,
      budgetIncludesFees,
      clientPaysForMedia,
      feePct,
      buyType: line.buyType,
    })
    media += amounts.deliveryMediaAmount
    fee += amounts.feeAmount
    nett += amounts.totalAmount

    const startDate = toDate(burst.startDate, campaignStart)
    const endDate = toDate(burst.endDate, campaignEnd)
    const deliverablesForBurst =
      sourceBursts.length === 1
        ? computeLineDeliverables(line, feePct, burstBudgets, oneNetMedia)
        : (() => {
            const bt = coerceBuyTypeWithDevWarn(buyType, "computeCampaignFinancials.burst")
            const unitRate =
              parseAmount(burst.buyAmount) ||
              (Number.isFinite(line.rate) ? line.rate : 0) ||
              0
            if (
              String(buyType).toLowerCase() === "bonus" ||
              String(buyType).toLowerCase() === "package_inclusions"
            ) {
              const manual =
                typeof burst.deliverables === "number"
                  ? burst.deliverables
                  : typeof burst.calculatedValue === "number"
                    ? burst.calculatedValue
                    : (line.deliverablesManual ?? 0)
              return roundDeliverables(bt as BuyType, manual)
            }
            const raw = computeDeliverableFromMedia({
              buyType: bt,
              rawBudget,
              buyAmount: unitRate,
              budgetIncludesFees,
              feePct,
              oneNetMedia,
            })
            return Number.isNaN(raw) ? 0 : roundDeliverables(bt, raw)
          })()

    billingBursts.push({
      startDate,
      endDate,
      mediaAmount: amounts.mediaAmount,
      deliveryMediaAmount: amounts.deliveryMediaAmount,
      feeAmount: amounts.feeAmount,
      totalAmount: amounts.totalAmount,
      mediaType: scheduleMediaType,
      noAdserving: line.noAdserving ?? false,
      feePercentage: feePct,
      clientPaysForMedia,
      budgetIncludesFees,
      deliverables: deliverablesForBurst,
      buyType,
      lineItemId: line.lineItemId,
      adServingRatePct: burst.adServingRatePct,
      adServingImpressions: burst.adServingImpressions,
    })

    const dShares = prorateAcrossMonths({
      amount: amounts.deliveryMediaAmount,
      burstStart: startDate,
      burstEnd: endDate,
      monthKeys,
    })
    const bShares = prorateAcrossMonths({
      amount: amounts.mediaAmount,
      burstStart: startDate,
      burstEnd: endDate,
      monthKeys,
    })
    for (const [m, v] of Object.entries(dShares)) {
      deliveryShares[m] = (deliveryShares[m] ?? 0) + v
    }
    for (const [m, v] of Object.entries(bShares)) {
      billingShares[m] = (billingShares[m] ?? 0) + v
    }
  }

  media = roundMoney2(media)
  fee = roundMoney2(fee)
  nett = roundMoney2(nett)
  const calculatedFee = fee

  const deliverables = computeLineDeliverables(line, feePct, burstBudgets, oneNetMedia)

  let billingMonths = moneyMapToMonthAmounts(billingShares)
  if (line.billingOverride?.mode === "manual" && line.billingOverride.months?.length) {
    billingMonths = line.billingOverride.months.map((m) => ({
      month: isoMonthToScheduleMonthYear(m.month),
      amount: roundMoney2(m.amount),
    }))
  }

  let feeBillingMonths: MonthAmount[] = []
  if (line.feeOverride?.mode === "manual" && line.feeOverride.months?.length) {
    feeBillingMonths = line.feeOverride.months.map((m) => ({
      month: isoMonthToScheduleMonthYear(m.month),
      amount: roundMoney2(m.amount),
    }))
    const overrideFeeSum = roundMoney2(
      feeBillingMonths.reduce((s, m) => s + m.amount, 0)
    )
    // Effective fee = override sum; media timing untouched. Shift nett by fee delta.
    fee = overrideFeeSum
    nett = roundMoney2(nett + (overrideFeeSum - calculatedFee))
  }

  const adServingBillingMonths: MonthAmount[] =
    line.adServingOverride?.mode === "manual"
      ? (line.adServingOverride.months ?? []).map((m) => ({
          month: isoMonthToScheduleMonthYear(m.month),
          amount: roundMoney2(m.amount),
        }))
      : []

  return {
    input: line,
    feePct,
    scheduleMediaType,
    excluded,
    clientPaysForMedia,
    budgetIncludesFees,
    media,
    fee,
    calculatedFee,
    nett,
    deliverables,
    deliveryMonths: moneyMapToMonthAmounts(deliveryShares),
    billingMonths,
    feeBillingMonths,
    adServingBillingMonths,
    bursts: billingBursts,
    billingOverride: line.billingOverride,
    feeOverride: line.feeOverride,
  }
}

function groupBurstsByMediaType(lines: ResolvedLine[]): Record<string, BillingBurst[]> {
  const out: Record<string, BillingBurst[]> = {}
  for (const line of lines) {
    const key = line.scheduleMediaType
    if (!out[key]) out[key] = []
    out[key]!.push(...line.bursts)
  }
  return out
}

function applyManualBillingOverrides(
  billingSchedule: BillingMonth[],
  lines: ResolvedLine[]
): BillingMonth[] {
  let next = billingSchedule.map((m) => ({
    ...m,
    mediaCosts: { ...m.mediaCosts },
  }))

  for (const line of lines) {
    if (line.excluded) continue
    if (line.billingOverride?.mode !== "manual") continue
    if (!line.billingOverride.months?.length) continue

    const autoShares: Record<string, number> = {}
    for (const burst of line.bursts) {
      const shares = prorateAcrossMonths({
        amount: burst.mediaAmount,
        burstStart: burst.startDate,
        burstEnd: burst.endDate,
        monthKeys: next.map((m) => m.monthYear),
      })
      for (const [m, v] of Object.entries(shares)) {
        autoShares[m] = (autoShares[m] ?? 0) + v
      }
    }

    for (const [month, amount] of Object.entries(autoShares)) {
      const idx = next.findIndex((m) => m.monthYear === month)
      if (idx < 0) continue
      next[idx] = adjustBillingMonthMedia(next[idx]!, line.scheduleMediaType, -amount)
    }

    for (const { month, amount } of line.billingOverride.months) {
      const monthYear = isoMonthToScheduleMonthYear(month)
      let idx = next.findIndex((m) => m.monthYear === monthYear)
      if (idx < 0) {
        // Month outside campaign span — append a sparse row.
        next = [...next, emptyBillingMonth(monthYear)]
        idx = next.length - 1
      }
      next[idx] = adjustBillingMonthMedia(
        next[idx]!,
        line.scheduleMediaType,
        roundMoney2(amount)
      )
    }
  }

  return next
}

/**
 * Replace auto-prorated billing fee with per-line feeOverride months.
 * Delivery schedule / media timing are not touched.
 */
function applyManualFeeOverrides(
  billingSchedule: BillingMonth[],
  lines: ResolvedLine[]
): BillingMonth[] {
  let next = billingSchedule.map((m) => ({
    ...m,
    mediaCosts: { ...m.mediaCosts },
  }))

  for (const line of lines) {
    if (line.excluded) continue
    if (line.feeOverride?.mode !== "manual") continue
    if (!line.feeOverride.months?.length) continue

    const autoShares: Record<string, number> = {}
    for (const burst of line.bursts) {
      const shares = prorateAcrossMonths({
        amount: burst.feeAmount,
        burstStart: burst.startDate,
        burstEnd: burst.endDate,
        monthKeys: next.map((m) => m.monthYear),
      })
      for (const [m, v] of Object.entries(shares)) {
        autoShares[m] = (autoShares[m] ?? 0) + v
      }
    }

    for (const [month, amount] of Object.entries(autoShares)) {
      const idx = next.findIndex((m) => m.monthYear === month)
      if (idx < 0) continue
      next[idx] = adjustBillingMonthFee(next[idx]!, -amount)
    }

    for (const { month, amount } of line.feeOverride.months) {
      const monthYear = isoMonthToScheduleMonthYear(month)
      let idx = next.findIndex((m) => m.monthYear === monthYear)
      if (idx < 0) {
        next = [...next, emptyBillingMonth(monthYear)]
        idx = next.length - 1
      }
      next[idx] = adjustBillingMonthFee(next[idx]!, roundMoney2(amount))
    }
  }

  return next
}

/**
 * Prebill moves only the timing of a line's ad serving; the amount stays the
 * line's computed ad serving. Stored months are rescaled to today's total so a
 * later deliverables change can never bill a stale ad serving amount.
 */
function rebaseAdServingOverrides(
  lines: ResolvedLine[],
  monthKeys: string[],
  opts: AttachScheduleLineDetailOpts
): ResolvedLine[] {
  return lines.map((line) => {
    if (!line.adServingBillingMonths.length) return line
    const auto = adServingMonthlyAmountsForLine(toScheduleLineDetailSource(line), monthKeys, opts)
    if (!auto) return { ...line, adServingBillingMonths: [] }
    const autoCents = sumCents(Object.values(auto).map(toCents))
    const storedCents = sumCents(line.adServingBillingMonths.map((m) => toCents(m.amount)))
    if (autoCents === storedCents) return line
    if (storedCents === 0) return { ...line, adServingBillingMonths: [] }
    let allocated = 0
    const months = line.adServingBillingMonths.map((m, i, arr) => {
      const cents =
        i === arr.length - 1
          ? autoCents - allocated
          : Math.round((toCents(m.amount) * autoCents) / storedCents)
      allocated += cents
      return { month: m.month, amount: fromCents(cents) }
    })
    return { ...line, adServingBillingMonths: months }
  })
}

/**
 * Replace a line's burst-timed billing ad serving with its Prebill months
 * (component `adserving` in billing_overrides). Only the timing moves.
 */
function applyManualAdServingOverrides(
  billingSchedule: BillingMonth[],
  lines: ResolvedLine[],
  /** The line's own share of the header ad serving, from the same schedule compute as the header. */
  lineHeaderAdServing: (line: ResolvedLine) => Record<string, number>
): BillingMonth[] {
  let next = billingSchedule.map((m) => ({ ...m, mediaCosts: { ...m.mediaCosts } }))

  for (const line of lines) {
    if (line.excluded) continue
    if (!line.adServingBillingMonths.length) continue
    const auto = lineHeaderAdServing(line)

    for (const [month, amount] of Object.entries(auto)) {
      const idx = next.findIndex((m) => m.monthYear === month)
      if (idx < 0) continue
      next[idx] = adjustBillingMonthAdServing(next[idx]!, -amount)
    }

    for (const { month, amount } of line.adServingBillingMonths) {
      let idx = next.findIndex((m) => m.monthYear === month)
      if (idx < 0) {
        next = [...next, emptyBillingMonth(month)]
        idx = next.length - 1
      }
      next[idx] = adjustBillingMonthAdServing(next[idx]!, amount)
    }
  }

  return next
}

function sumScheduleField(
  months: BillingMonth[],
  field: "adservingTechFees" | "production" | "feeTotal" | "mediaTotal"
): number {
  return dollarsFromLineCents(months.map((m) => parseMonthMoney(m[field])))
}

function dollarsFromLineCents(values: number[]): number {
  if (values.length === 0) return 0
  return fromCents(sumCents(values.map((value) => toCents(value))))
}

function buildDeliveryVsBillingDelta(
  deliverySchedule: BillingMonth[],
  billingSchedule: BillingMonth[],
  lines: ResolvedLine[]
): DeliveryVsBillingDelta[] {
  const months = new Set<string>()
  for (const m of deliverySchedule) months.add(m.monthYear)
  for (const m of billingSchedule) months.add(m.monthYear)

  const deliveryByMonth = new Map(
    deliverySchedule.map((m) => [m.monthYear, parseMonthMoney(m.mediaTotal)] as const)
  )
  const billingByMonth = new Map(
    billingSchedule.map((m) => [m.monthYear, parseMonthMoney(m.mediaTotal)] as const)
  )

  const result: DeliveryVsBillingDelta[] = []

  for (const month of [...months].sort((a, b) => a.localeCompare(b))) {
    const deliveryMedia = deliveryByMonth.get(month) ?? 0
    const billingMedia = billingByMonth.get(month) ?? 0
    const media = roundMoney2(deliveryMedia - billingMedia)
    if (Math.abs(media) < 0.005) continue

    const reasons: string[] = []
    let explained = 0

    let excludedMedia = 0
    let clientPaysMedia = 0
    let prepaymentShift = 0

    for (const line of lines) {
      const deliveryAmt =
        line.deliveryMonths.find((m) => m.month === month)?.amount ?? 0
      const billingAmt =
        line.billingMonths.find((m) => m.month === month)?.amount ?? 0

      if (line.excluded && Math.abs(deliveryAmt) > 1e-9) {
        excludedMedia += deliveryAmt
      }
      if (!line.excluded && line.clientPaysForMedia && Math.abs(deliveryAmt) > 1e-9) {
        // Billing media is 0 for client-pays; delivery retains full media.
        clientPaysMedia += deliveryAmt
      }
      if (
        !line.excluded &&
        line.billingOverride?.mode === "manual" &&
        line.billingOverride.reason === "prepayment"
      ) {
        prepaymentShift += roundMoney2(deliveryAmt - billingAmt)
      }
    }

    if (Math.abs(excludedMedia) > 0.005) {
      reasons.push("excluded")
      explained += excludedMedia
    }
    if (Math.abs(clientPaysMedia) > 0.005) {
      reasons.push("client_pays_media")
      explained += clientPaysMedia
    }
    if (Math.abs(prepaymentShift) > 0.005) {
      reasons.push("prepayment")
      explained += prepaymentShift
    }

    const residual = roundMoney2(media - explained)
    if (Math.abs(residual) > 0.02 || reasons.length === 0) {
      reasons.push("rounding")
    }

    result.push({ month, media, reasons })
  }

  return result
}

function toPerLineResult(line: ResolvedLine): PerLineResult {
  return {
    lineItemId: line.input.lineItemId,
    mediaType: line.scheduleMediaType,
    media: line.media,
    fee: line.fee,
    nett: line.nett,
    deliverables: line.deliverables,
    deliveryMonths: line.deliveryMonths,
    billingMonths: line.billingMonths,
    flags: {
      clientPaysForMedia: line.clientPaysForMedia,
      manualBilling: line.billingOverride?.mode === "manual",
      manualFee: line.feeOverride?.mode === "manual",
      prepaid:
        line.billingOverride?.reason === "prepayment" &&
        line.feeOverride?.reason === "prepayment",
      mediaPrepaid:
        line.billingOverride?.reason === "prepayment" &&
        line.feeOverride?.reason !== "prepayment",
      excluded: line.excluded,
    },
  }
}

function toScheduleLineDetailSource(line: ResolvedLine): ScheduleLineDetailSource {
  return {
    lineItemId: line.input.lineItemId,
    scheduleMediaType: line.scheduleMediaType,
    buyType: line.input.buyType,
    clientPaysForMedia: line.clientPaysForMedia,
    excluded: line.excluded,
    label: line.input.label,
    scheduleHeader1: line.input.scheduleHeader1,
    scheduleHeader2: line.input.scheduleHeader2,
    billingMonths: line.billingMonths,
    deliveryMonths: line.deliveryMonths,
    feeBillingMonths: line.feeBillingMonths,
    adServingBillingMonths: line.adServingBillingMonths,
    bursts: line.bursts,
    billingOverride: line.billingOverride,
    feeOverride: line.feeOverride,
  }
}

/**
 * Compute campaign financials from line inputs + client fee loading.
 *
 * `computeBurstAmounts` already expresses both `budgetIncludesFees`
 * interpretations (gross split vs net + gross-up) — no fork/extension needed.
 */
export function computeCampaignFinancials(
  lineItems: LineItemInput[],
  client: { feeLoading: FeeLoading },
  opts?: ComputeCampaignFinancialsOpts
): CampaignFinancials {
  const { start: campaignStart, end: campaignEnd } = campaignDateBounds(lineItems, opts)

  const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ] as const
  const monthKeys: string[] = []
  {
    let cur = new Date(campaignStart.getFullYear(), campaignStart.getMonth(), 1)
    const endMonth = new Date(campaignEnd.getFullYear(), campaignEnd.getMonth(), 1)
    while (cur <= endMonth) {
      const y = cur.getFullYear()
      const mi = cur.getMonth()
      monthKeys.push(`${MONTH_NAMES[mi]} ${y}`)
      cur = new Date(y, mi + 1, 1)
    }
  }

  const getRateForMediaType = opts?.getRateForMediaType ?? (() => 0)
  const adservaudio = opts?.adservaudio ?? 0

  const resolved = rebaseAdServingOverrides(
    lineItems.map((line) =>
      buildResolvedLine(line, client.feeLoading, campaignStart, campaignEnd, monthKeys, opts?.oneNetMedia)
    ),
    monthKeys,
    { getRateForMediaType, adservaudio }
  )

  const allLinesForDelivery = resolved
  const approvedForBilling = resolved.filter((l) => !l.excluded)

  const isManualBilling = opts?.isManualBilling ?? false

  const { deliveryMonths: deliverySchedule } = computeBillingAndDeliveryMonths({
    campaignStart,
    campaignEnd,
    burstsByMediaType: groupBurstsByMediaType(allLinesForDelivery),
    getRateForMediaType,
    adservaudio,
    isManualBilling,
  })

  const { billingMonths: autoBillingSchedule, deliveryMonths: approvedDelivery } =
    computeBillingAndDeliveryMonths({
      campaignStart,
      campaignEnd,
      burstsByMediaType: groupBurstsByMediaType(approvedForBilling),
      getRateForMediaType,
      adservaudio,
      isManualBilling,
    })

  const lineDetailOpts = {
    getRateForMediaType,
    adservaudio,
  }
  const billingScheduleHeaders = sortBillingMonths(
    applyManualAdServingOverrides(
      applyManualFeeOverrides(
        applyManualBillingOverrides(autoBillingSchedule, approvedForBilling),
        approvedForBilling
      ),
      approvedForBilling,
      (line) =>
        Object.fromEntries(
          computeBillingAndDeliveryMonths({
            campaignStart,
            campaignEnd,
            burstsByMediaType: groupBurstsByMediaType([line]),
            getRateForMediaType,
            adservaudio,
            isManualBilling,
          }).billingMonths.map((m) => [m.monthYear, parseMonthMoney(m.adservingTechFees)])
        )
    )
  )

  const lineDetailSources = resolved.map(toScheduleLineDetailSource)
  // Plan-C S1-P1b: populate month.lineItems (media + fee monthly maps) so
  // server-generated blobs are byte-compatible with the editor shape and
  // explode into real line_item_id schedule_months rows.
  // No campaign dates: spread over the schedule months rather than drop the money.
  const extraFeeMonths = opts?.extraFees?.campaignMonths.length
    ? opts.extraFees.campaignMonths
    : monthKeys.map(scheduleMonthYearToIso)
  const extraFeesByMonth = extraFeeCentsByMonth(opts?.extraFees?.fees ?? [], extraFeeMonths)
  const billingSchedule = applyExtraFees(
    attachScheduleLineDetail(billingScheduleHeaders, lineDetailSources, "billing", lineDetailOpts),
    extraFeesByMonth
  )
  const deliveryScheduleWithLines = applyExtraFees(
    attachScheduleLineDetail(deliverySchedule, lineDetailSources, "delivery", lineDetailOpts),
    extraFeesByMonth
  )

  const approved = resolved.filter((l) => !l.excluded)
  // Production is its own MBA component (see approvedSlice.ts:120, computeSchedule.ts:145,
  // buildMbaFromPersisted.ts:229). It must never be inside grossMedia or nettExGst counts it twice.
  const grossMedia = dollarsFromLineCents(
    approved.filter((l) => l.scheduleMediaType !== "production").map((l) => l.media)
  )
  // MBA fee follows effective per-line fees (override sum where present).
  const calculatedFeeTotal = dollarsFromLineCents(approved.map((l) => l.calculatedFee))
  const lineFee = dollarsFromLineCents(approved.map((l) => l.fee))
  const fee = fromCents(sumCents([toCents(lineFee), toCents(extraFeesInMonths(billingSchedule))]))
  const adServing = sumScheduleField(approvedDelivery, "adservingTechFees")
  const production = sumScheduleField(approvedDelivery, "production")
  const nettExGst = fromCents(
    sumCents([toCents(grossMedia), toCents(fee), toCents(adServing), toCents(production)])
  )
  const nettIncGst = addGst(nettExGst)

  const mbaScopeTotals: MbaScopeTotals = {
    grossMedia,
    fee,
    adServing,
    production,
    nettExGst,
    nettIncGst,
  }

  // mbaFeeAdjusted is TRUE only when a fee override reached compute whose months
  // do not sum to the calculated fee. Since 6 Aug 2026 both write paths refuse
  // such an override, so this must be false for all persisted data. If it is
  // ever true in production, a write gate has been bypassed — treat it as a
  // defect signal, not a feature.
  const mbaFeeAdjusted = Math.abs(lineFee - calculatedFeeTotal) > 0.005
  const rebill_needed = mbaFeeAdjusted

  const clientPaysMedia = roundMoney2(
    approved.filter((l) => l.clientPaysForMedia).reduce((s, l) => s + l.media, 0)
  )
  const billableMbaExGst = roundMoney2(nettExGst - clientPaysMedia)
  const billingScheduleTotalExGst = roundMoney2(
    billingSchedule.reduce((s, m) => s + monthExGstFromScheduleEntry(m as unknown as Record<string, unknown>), 0)
  )

  const validationResult = validateBillableEqualsMba({
    mbaTotalExGst: billableMbaExGst,
    billingScheduleTotalExGst,
  })

  const full: CampaignFinancials = {
    perLine: resolved.map(toPerLineResult),
    deliverySchedule: deliveryScheduleWithLines,
    billingSchedule,
    mbaScopeTotals,
    deliveryVsBillingDelta: buildDeliveryVsBillingDelta(
      deliveryScheduleWithLines,
      billingSchedule,
      resolved
    ),
    validation: {
      billableEqualsMba: validationResult.ok,
      deltaExGst: validationResult.deltaExGst,
    },
    mbaFeeAdjusted,
    rebill_needed,
    reconciliation: {
      clientPaysMedia,
      billableMbaExGst,
      billingScheduleTotalExGst,
    },
  }

  return scopeCampaignFinancialsToSelectedMonths(full, opts?.selectedMonthYears)
}

/**
 * Per line id, the fee by month from the billing schedule's line detail, or no
 * entry when the line has no fee months there. Same read as `computeApprovedSlice`.
 */
function feeMonthsByLineFromSchedule(
  billingSchedule: readonly BillingMonth[]
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const month of billingSchedule) {
    const lineItems = month.lineItems
    if (!lineItems) continue
    for (const items of Object.values(lineItems)) {
      if (!Array.isArray(items)) continue
      for (const li of items) {
        const id = String(li?.id ?? "").trim()
        const fees = li?.feeMonthlyAmounts
        if (!id || !fees || typeof fees !== "object") continue
        let byMonth = out.get(id)
        if (!byMonth) {
          byMonth = new Map()
          out.set(id, byMonth)
        }
        const amount = Number(fees[month.monthYear] ?? 0)
        byMonth.set(
          month.monthYear,
          roundMoney2((byMonth.get(month.monthYear) ?? 0) + (Number.isFinite(amount) ? amount : 0))
        )
      }
    }
  }
  return out
}

/**
 * Narrow MBA + billing to selected months; leave delivery full-campaign.
 * No-op when selection is empty or covers every delivery month.
 * S4 (fee months follow billing): a line's fee is its fee billing months in
 * the selection (the billing schedule's `feeMonthlyAmounts`, hand edits and
 * media-only Prebill included), the same read as `computeApprovedSlice`, for
 * every partial reader. A line with no fee months keeps the media share.
 */
export function scopeCampaignFinancialsToSelectedMonths(
  financials: CampaignFinancials,
  selectedMonthYears: readonly string[] | undefined | null
): CampaignFinancials {
  if (!selectedMonthYears || selectedMonthYears.length === 0) return financials

  const selectedSet = new Set(selectedMonthYears)
  const campaignMonths = financials.deliverySchedule.map((m) => m.monthYear)
  if (campaignMonths.length === 0) {
    const billingMonths = financials.billingSchedule.map((m) => m.monthYear)
    if (
      billingMonths.length === 0 ||
      (billingMonths.every((m) => selectedSet.has(m)) &&
        selectedMonthYears.length >= billingMonths.length)
    ) {
      return financials
    }
  } else if (
    campaignMonths.every((m) => selectedSet.has(m)) &&
    selectedMonthYears.length >= campaignMonths.length
  ) {
    return financials
  }

  const billingSchedule = financials.billingSchedule.filter((m) =>
    selectedSet.has(m.monthYear)
  )
  const deliverySchedule = financials.deliverySchedule
  const feeMonthsByLine = feeMonthsByLineFromSchedule(financials.billingSchedule)

  const perLine = financials.perLine.map((line) => {
    if (line.flags.excluded) return line
    const scopedBillingMonths = line.billingMonths.filter((m) => selectedSet.has(m.month))
    const media = roundMoney2(scopedBillingMonths.reduce((s, m) => s + m.amount, 0))
    const fullBillingMedia = roundMoney2(
      line.billingMonths.reduce((s, m) => s + m.amount, 0)
    )
    const lineFeeMonths = feeMonthsByLine.get(String(line.lineItemId).trim())
    const fee = lineFeeMonths
      ? roundMoney2(
          [...lineFeeMonths.entries()]
            .filter(([month]) => selectedSet.has(month))
            .reduce((s, [, amount]) => s + amount, 0)
        )
      : fullBillingMedia > 0.005
        ? roundMoney2(line.fee * (media / fullBillingMedia))
        : 0
    return {
      ...line,
      media,
      fee,
      nett: roundMoney2(media + fee),
      billingMonths: scopedBillingMonths,
    }
  })

  const approved = perLine.filter((l) => !l.flags.excluded)
  // Production is its own MBA component (see approvedSlice.ts:120, computeSchedule.ts:145,
  // buildMbaFromPersisted.ts:229). It must never be inside grossMedia or nettExGst counts it twice.
  const grossMedia = dollarsFromLineCents(
    approved.filter((l) => l.mediaType !== "production").map((l) => l.media)
  )
  const fee = fromCents(
    sumCents([
      toCents(dollarsFromLineCents(approved.map((l) => l.fee))),
      toCents(extraFeesInMonths(billingSchedule)),
    ])
  )
  const adServing = sumScheduleField(billingSchedule, "adservingTechFees")
  const production = sumScheduleField(billingSchedule, "production")
  const nettExGst = fromCents(
    sumCents([toCents(grossMedia), toCents(fee), toCents(adServing), toCents(production)])
  )
  const nettIncGst = addGst(nettExGst)

  const mbaScopeTotals: MbaScopeTotals = {
    grossMedia,
    fee,
    adServing,
    production,
    nettExGst,
    nettIncGst,
  }

  const clientPaysMedia = roundMoney2(
    approved.filter((l) => l.flags.clientPaysForMedia).reduce((s, l) => s + l.media, 0)
  )
  const billableMbaExGst = roundMoney2(nettExGst - clientPaysMedia)
  const billingScheduleTotalExGst = roundMoney2(
    billingSchedule.reduce(
      (s, m) => s + monthExGstFromScheduleEntry(m as unknown as Record<string, unknown>),
      0
    )
  )
  const validationResult = validateBillableEqualsMba({
    mbaTotalExGst: billableMbaExGst,
    billingScheduleTotalExGst,
  })

  return {
    perLine,
    deliverySchedule,
    billingSchedule,
    mbaScopeTotals,
    deliveryVsBillingDelta: buildDeliveryVsBillingDelta(deliverySchedule, billingSchedule, []),
    validation: {
      billableEqualsMba: validationResult.ok,
      deltaExGst: validationResult.deltaExGst,
    },
    // Fee-adjusted flag is campaign-level; keep prior when month-scoping.
    mbaFeeAdjusted: financials.mbaFeeAdjusted,
    rebill_needed: financials.rebill_needed,
    reconciliation: {
      clientPaysMedia,
      billableMbaExGst,
      billingScheduleTotalExGst,
    },
  }
}
