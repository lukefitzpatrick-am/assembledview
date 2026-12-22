import { parseMoney, roundMoney2 } from "@/lib/money"
import type { BillingLineItem, BillingMonth } from "@/lib/billing/types"

/** Unwrap string / `{ months: [...] }` / top-level array from media_plan_versions or API. */
export function normalizeBillingScheduleToArray(raw: unknown): unknown[] | null {
  if (raw == null || raw === "") return null
  let v: unknown = raw
  if (typeof v === "string") {
    const t = v.trim()
    if (!t) return null
    try {
      v = JSON.parse(t) as unknown
    } catch {
      return null
    }
  }
  if (Array.isArray(v)) return v.length > 0 ? v : null
  if (v && typeof v === "object" && Array.isArray((v as { months?: unknown }).months)) {
    const m = (v as { months: unknown[] }).months
    return m.length > 0 ? m : null
  }
  return null
}

const parseMoneySaved = (val: unknown) => parseFloat(String(val ?? "").replace(/[^0-9.-]/g, "")) || 0

/**
 * Total-only rows: `parseMoney` first, so "($100.00)" is -$100 as on the
 * mediaTypes path. Strings `parseMoney` cannot read ("AU$1,000.00",
 * "1000.") keep the old loose read, so those months do not change.
 */
const parseMoneyTotalOnly = (val: unknown) => parseMoney(val) ?? parseMoneySaved(val)

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function optionalFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

const MEDIA_COST_KEYS = [
  "search", "socialMedia", "television", "radio", "newspaper", "magazines", "ooh", "cinema",
  "digiDisplay", "digiAudio", "digiVideo", "bvod", "integration", "progDisplay", "progVideo",
  "progBvod", "progAudio", "progOoh", "influencers", "production",
] as const

const fmtAud = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })

/**
 * B4 (P6, Luke 2 Nov 2026): a saved month that has line items but no month
 * media total gets it rebuilt from its line items (and per-type media costs
 * when those are missing too). Media total is the month's line amounts
 * outside production (production is its own header). A saved media total is
 * never replaced. The old editor parser did not do this: it worked media out
 * as total minus fee, ad serving and production, and dropped the line items.
 * Edge case: a saved `production` (even "$0.00") wins over the production
 * line items for the month's production header.
 */
/** Keep the extra-fee part of the month fee (Q1006) as saved. */
function extraFeesOf(entry: { extraFees?: unknown }): { extraFees?: string } {
  const v = entry.extraFees
  return v == null || String(v).trim() === "" ? {} : { extraFees: String(v) }
}

function fillMissingMonthHeaders(month: BillingMonth): BillingMonth {
  const lineItems = month.lineItems as Record<string, BillingLineItem[] | undefined> | undefined
  if (!lineItems || typeof lineItems !== "object") return month
  const hasMediaTotal = month.mediaTotal != null && String(month.mediaTotal).trim() !== ""
  // Only the row-4 shape (no month media total) is rebuilt; a saved total is kept as is.
  if (hasMediaTotal) return month
  const hasMediaCosts = month.mediaCosts != null && typeof month.mediaCosts === "object"
  const byKey: Record<string, number> = {}
  for (const [key, items] of Object.entries(lineItems)) {
    if (!Array.isArray(items)) continue
    byKey[key] = items.reduce((sum, li) => sum + (Number(li?.monthlyAmounts?.[month.monthYear]) || 0), 0)
  }
  const media = Object.entries(byKey).reduce((sum, [k, v]) => (k === "production" ? sum : sum + v), 0)
  const blank = (v: unknown) => v == null || String(v).trim() === ""
  const fee = parseMoney(month.feeTotal) ?? 0
  const adserving = parseMoney(month.adservingTechFees) ?? 0
  const production = parseMoney(month.production) ?? byKey.production ?? 0
  const next: BillingMonth = {
    ...month,
    mediaTotal: fmtAud.format(media),
    feeTotal: blank(month.feeTotal) ? fmtAud.format(0) : month.feeTotal,
    adservingTechFees: blank(month.adservingTechFees) ? fmtAud.format(0) : month.adservingTechFees,
    production: blank(month.production) ? fmtAud.format(production) : month.production,
    totalAmount: blank(month.totalAmount) ? fmtAud.format(media + fee + adserving + production) : month.totalAmount,
  }
  if (!hasMediaCosts) {
    next.mediaCosts = Object.fromEntries(
      MEDIA_COST_KEYS.map((k) => [
        k,
        fmtAud.format(k === "production" ? production : byKey[k] ?? 0),
      ]),
    ) as BillingMonth["mediaCosts"]
  }
  return next
}

/**
 * Parse persisted `billingSchedule` JSON (compact Xano / MBA shape) into `BillingMonth[]`
 * for finance hub Alter Billing. Mirrors the edit page hydrate path.
 *
 * The month fee is always the saved `feeTotal` (0 when absent). There is no
 * fee-on-top estimate here: fees come from the saved schedule or the gross-up
 * engine (computeBurstAmounts), never from media x fee % at parse time.
 * Minus signs are kept (credits). The media plan editor reads saved billing
 * through this parser too (B4).
 */
export function parsePersistedBillingScheduleToMonths(
  billingSchedule: unknown,
): BillingMonth[] | null {
  const parsed = normalizeBillingScheduleToArray(billingSchedule)
  if (!parsed) return null

  const sample = parsed[0] as Record<string, unknown> | undefined
  const mediaTypesRaw = sample?.mediaTypes ?? (sample as { media_types?: unknown }).media_types
  // C1 / computeCampaignFinancials shape: month headers already present (mediaTotal +
  // mediaCosts), optionally with lineItems. Must preserve as-is — the legacy mediaTypes
  // rebuild path zeroes mediaCosts while keeping mediaTotal from totalAmount−fees, which
  // then double-counts when edit-page append seeds line items (20k subtotal vs 10k columns).
  if (
    sample &&
    typeof sample === "object" &&
    typeof sample.monthYear === "string" &&
    !Array.isArray(mediaTypesRaw) &&
    ("mediaTotal" in sample || "mediaCosts" in sample ||
      (sample.lineItems &&
        typeof sample.lineItems === "object" &&
        !Array.isArray(sample.lineItems)))
  ) {
    return (JSON.parse(JSON.stringify(parsed)) as BillingMonth[]).map(fillMissingMonthHeaders)
  }

  const currencyFormatter = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })
  const mediaTypeLabelMap: Record<string, string> = {
    Search: "search",
    "Social Media": "socialMedia",
    Television: "television",
    Radio: "radio",
    Newspaper: "newspaper",
    Magazines: "magazines",
    OOH: "ooh",
    Cinema: "cinema",
    "Digital Display": "digiDisplay",
    "Digital Audio": "digiAudio",
    "Digital Video": "digiVideo",
    BVOD: "bvod",
    Integration: "integration",
    "Programmatic Display": "progDisplay",
    "Programmatic Video": "progVideo",
    "Programmatic BVOD": "progBvod",
    "Programmatic Audio": "progAudio",
    "Programmatic OOH": "progOoh",
    Influencers: "influencers",
  }

  const parsedBillingMonthRows: BillingMonth[] = (parsed as Record<string, unknown>[]).map((entry) => {
    const monthYear =
      String(entry.monthYear ?? entry.month_year ?? entry.month ?? entry.month_label ?? "") || ""
    const mediaCosts: BillingMonth["mediaCosts"] = {
      search: "$0.00",
      socialMedia: "$0.00",
      television: "$0.00",
      radio: "$0.00",
      newspaper: "$0.00",
      magazines: "$0.00",
      ooh: "$0.00",
      cinema: "$0.00",
      digiDisplay: "$0.00",
      digiAudio: "$0.00",
      digiVideo: "$0.00",
      bvod: "$0.00",
      integration: "$0.00",
      progDisplay: "$0.00",
      progVideo: "$0.00",
      progBvod: "$0.00",
      progAudio: "$0.00",
      progOoh: "$0.00",
      influencers: "$0.00",
      production: "$0.00",
    }

    let totalMedia = 0
    const lineItems: Record<string, BillingLineItem[]> = {}

    const entryMediaTypes = entry.mediaTypes ?? entry.media_types
    if (entryMediaTypes && Array.isArray(entryMediaTypes)) {
      entryMediaTypes.forEach((mediaType: Record<string, unknown>) => {
        const label =
          (mediaType.mediaType as string) ||
          (mediaType.media_type as string) ||
          (mediaType.type as string) ||
          (mediaType.name as string) ||
          ""
        const mediaKey = mediaTypeLabelMap[label] || String(label).toLowerCase()

        if (mediaType.lineItems && Array.isArray(mediaType.lineItems)) {
          const mediaTotal = (mediaType.lineItems as Record<string, unknown>[]).reduce((sum: number, item) => {
            const amountStr = item.amount ?? item.__amountValue ?? "0"
            const amount = parseMoney(amountStr) ?? 0
            return sum + (amount || 0)
          }, 0)

          ;(mediaCosts as Record<string, string>)[mediaKey] = currencyFormatter.format(mediaTotal)
          totalMedia += mediaTotal

          lineItems[mediaKey] = (mediaType.lineItems as Record<string, unknown>[]).map((item) => {
            const amount = parseMoney(item.amount ?? item.__amountValue ?? "0") ?? 0
            const monthlyAmounts: Record<string, number> = {}
            ;(parsed as Record<string, unknown>[]).forEach((e) => {
              const m = String(e.monthYear ?? e.month ?? "").trim()
              monthlyAmounts[m] = m === monthYear ? amount : 0
            })

            const rawLiId = item.lineItemId ?? item.line_item_id
            const mediaAmount = optionalFiniteNumber(item.mediaAmount)
            const feeAmount = optionalFiniteNumber(item.feeAmount)
            const mediaTypeValue = optionalString(item.mediaType)
            const publisher = optionalString(item.publisher)
            const buyType = optionalString(item.buyType)
            const format = optionalString(item.format)
            const station = optionalString(item.station)
            const feeMonthlyAmounts =
              feeAmount !== undefined
                ? Object.fromEntries(
                    (parsed as Record<string, unknown>[]).map((e) => {
                      const m = String(e.monthYear ?? e.month ?? "").trim()
                      return [m, m === monthYear ? feeAmount : 0]
                    })
                  )
                : undefined
            const billingMode =
              item.billingMode === "auto" || item.billingMode === "manual"
                ? item.billingMode
                : undefined
            return {
              id:
                rawLiId != null && String(rawLiId).trim() !== ""
                  ? String(rawLiId)
                  : `${mediaKey}-${item.header1}-${item.header2}`,
              header1: String(item.header1 ?? ""),
              header2: String(item.header2 ?? ""),
              monthlyAmounts,
              totalAmount: amount,
              ...(mediaTypeValue ? { mediaType: mediaTypeValue } : {}),
              ...(publisher ? { publisher } : {}),
              ...(buyType ? { buyType } : {}),
              ...(format ? { format } : {}),
              ...(station ? { station } : {}),
              ...(mediaAmount !== undefined ? { mediaAmount } : {}),
              ...(feeAmount !== undefined ? { feeAmount, feeMonthlyAmounts, totalFeeAmount: feeAmount } : {}),
              ...(item.clientPaysForMedia === true ? { clientPaysForMedia: true } : {}),
              ...(billingMode ? { billingMode } : {}),
            }
          })
        }
      })
    }

    // The saved fee as saved, minus sign included (P6): a credit stays a credit.
    const finalFeeTotal = entry.feeTotal ? parseMoney(entry.feeTotal) ?? 0 : 0

    const adservingTechFees = parseMoney(entry.adservingTechFees ?? entry.adServing ?? 0) ?? 0
    const production = parseMoney(entry.production ?? 0) ?? 0
    let totalAmountNum = totalMedia + finalFeeTotal + adservingTechFees + production

    if (
      Object.keys(lineItems).length === 0 &&
      (!entry.mediaTypes || !Array.isArray(entry.mediaTypes) || entry.mediaTypes.length === 0) &&
      (!(entry as { media_types?: unknown }).media_types ||
        !Array.isArray((entry as { media_types: unknown[] }).media_types) ||
        (entry as { media_types: unknown[] }).media_types.length === 0)
    ) {
      const legacyTotal = parseMoneyTotalOnly(entry.totalAmount ?? entry.amount)
      const feeLegacy = parseMoneyTotalOnly(entry.feeTotal)
      const adservLegacy = parseMoneyTotalOnly(entry.adservingTechFees ?? entry.adServing)
      const prodLegacy = parseMoneyTotalOnly(entry.production)
      // Minus signs are kept here too (P6): a -$100 credit month stays -$100.
      // A positive total keeps its old floor (media never below 0).
      if (
        monthYear &&
        (legacyTotal !== 0 || feeLegacy !== 0 || adservLegacy !== 0 || prodLegacy !== 0)
      ) {
        const inferredMedia =
          legacyTotal > 0
            ? Math.max(0, legacyTotal - feeLegacy - adservLegacy - prodLegacy)
            : legacyTotal < 0
              ? // Cents, never -0: a credit that nets to nothing shows "$0.00", not "-$0.00".
                roundMoney2(legacyTotal - feeLegacy - adservLegacy - prodLegacy)
              : totalMedia
        const useMedia = inferredMedia !== 0 ? inferredMedia : totalMedia
        const useFee = feeLegacy !== 0 ? feeLegacy : finalFeeTotal
        const useAd = adservLegacy !== 0 ? adservLegacy : adservingTechFees
        const useProd = prodLegacy !== 0 ? prodLegacy : production
        const productionLineItemsSumLegacy = (lineItems.production ?? []).reduce(
          (sum: number, item) => sum + (item.totalAmount ?? 0),
          0
        )
        const hasProductionLineItemsLegacy = productionLineItemsSumLegacy > 0
        const reconciledProductionLegacy = hasProductionLineItemsLegacy
          ? productionLineItemsSumLegacy
          : useProd
        mediaCosts.production = currencyFormatter.format(reconciledProductionLegacy)
        const finalProductionFormattedLegacy = currencyFormatter.format(reconciledProductionLegacy)
        totalAmountNum =
          legacyTotal !== 0
            ? legacyTotal
            : useMedia + useFee + useAd + reconciledProductionLegacy
        return {
          monthYear,
          mediaTotal: currencyFormatter.format(useMedia),
          feeTotal: currencyFormatter.format(useFee),
          totalAmount: currencyFormatter.format(totalAmountNum),
          adservingTechFees: currencyFormatter.format(useAd),
          production: finalProductionFormattedLegacy,
          ...extraFeesOf(entry),
          mediaCosts,
          lineItems: undefined,
        }
      }
    }

    const productionLineItemsSum = (lineItems.production ?? []).reduce(
      (sum: number, item) => sum + (item.totalAmount ?? 0),
      0
    )
    const hasProductionLineItems = productionLineItemsSum > 0
    const reconciledProduction = hasProductionLineItems ? productionLineItemsSum : production
    // C-162: production lines are the production header, never media too.
    if (hasProductionLineItems) totalMedia -= productionLineItemsSum
    mediaCosts.production = currencyFormatter.format(reconciledProduction)
    const finalProductionFormatted = currencyFormatter.format(reconciledProduction)
    totalAmountNum = totalMedia + finalFeeTotal + adservingTechFees + reconciledProduction

    return {
      monthYear,
      mediaTotal: currencyFormatter.format(totalMedia),
      feeTotal: currencyFormatter.format(finalFeeTotal),
      totalAmount: currencyFormatter.format(totalAmountNum),
      adservingTechFees: currencyFormatter.format(adservingTechFees),
      production: finalProductionFormatted,
      ...extraFeesOf(entry),
      mediaCosts,
      lineItems: Object.keys(lineItems).length > 0 ? lineItems : undefined,
    }
  })

  const allMonthKeys = parsedBillingMonthRows.map((m) => m.monthYear)

  parsedBillingMonthRows.forEach((month) => {
    if (!month.lineItems) return
    Object.entries(month.lineItems).forEach(([mediaKey, items]) => {
      items.forEach((item) => {
        allMonthKeys.forEach((mk) => {
          if (!(mk in item.monthlyAmounts)) {
            item.monthlyAmounts[mk] = 0
          }
        })
        parsedBillingMonthRows.forEach((otherMonth) => {
          if (otherMonth.monthYear === month.monthYear) return
          const otherItems = otherMonth.lineItems?.[mediaKey as keyof NonNullable<typeof otherMonth.lineItems>] as
            | BillingLineItem[]
            | undefined
          const match = otherItems?.find((oi) => oi.id === item.id)
          if (match && match.monthlyAmounts[otherMonth.monthYear]) {
            item.monthlyAmounts[otherMonth.monthYear] = match.monthlyAmounts[otherMonth.monthYear]
          }
        })
        item.totalAmount = Object.values(item.monthlyAmounts).reduce((sum, v) => sum + v, 0)
      })
    })
  })

  return parsedBillingMonthRows
}
