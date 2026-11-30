/**
 * Card ↔ expert-grid budget sync for lump-sum card entries.
 *
 * Expert Net media is rate×weekly-qty. A card lump-sum (budget set, no rate /
 * weekly allocation) imports as Net media $0; Apply then writes empty/"0"
 * bursts and wipes the card. These helpers project the card total onto the
 * grid on open, and refuse Apply that would zero a non-zero card budget
 * (except bonus / package_inclusions, where generated 0 is intended).
 */
import { parseBurstMoney } from "@/lib/mediaplan/formatBurstsForPersist"
import { formatBurstDateLocal } from "@/lib/mediaplan/burstDate"
import {
  expertRowGrossCost,
  expertRowQuantitySum,
  type ExpertRowCostFields,
} from "@/lib/mediaplan/expertRowCost"
import type { ExpertDailyValues } from "@/lib/mediaplan/expertDayModel"
import type { ExpertWeeklyValues } from "@/lib/mediaplan/expertModeWeeklySchedule"
import type { BuyType } from "@/lib/mediaplan/deliverableBudget"

/** Value-add buy types: generated budget 0 is intended, never a wipe to restore. */
const ZERO_MONEY_BUY_TYPES = new Set<BuyType>(["bonus", "package_inclusions"])

function isZeroMoneyBuyType(buyType: string | null | undefined): boolean {
  return ZERO_MONEY_BUY_TYPES.has(
    String(buyType || "").trim().toLowerCase() as BuyType
  )
}

export type LumpSumProjectableExpertRow = ExpertRowCostFields & {
  unitRate?: string | number | null
  weeklyValues: ExpertWeeklyValues
  dailyValues?: ExpertDailyValues
  mergedWeekSpans?: Array<{
    id?: string
    startWeekKey: string
    endWeekKey: string
    totalQty: number
    startYmd?: string
    endYmd?: string
  }>
  /** Import-time sum of card burst budgets (may exceed rate×qty before projection). */
  grossCost?: string | number | null
  /**
   * True when the card line has dated bursts that already carry a quantity.
   * A flight with no calculated quantity stays a lump-sum and may still fill
   * the first week.
   */
  hasDatedBursts?: boolean
  sourceLineItemId?: string
  id?: string
}

function parseRate(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0
  if (typeof v !== "string" || !v.trim()) return 0
  return parseBurstMoney(v)
}

/**
 * Rate + qty that make schedule gross equal `gross` for the given buy type
 * (fee split still applies later in the Net media column).
 */
export function rateAndQtyForCardGross(
  buyType: string | null | undefined,
  gross: number
): { rate: number; qty: number } {
  const bt = String(buyType || "").toLowerCase()
  if (!(gross > 0)) return { rate: 0, qty: 0 }
  if (isZeroMoneyBuyType(buyType)) {
    return { rate: 0, qty: 0 }
  }
  if (bt === "fixed_cost") {
    return { rate: gross, qty: 1 }
  }
  if (bt === "cpm") {
    // (qty/1000)×rate = gross → qty=1000, rate=gross
    return { rate: gross, qty: 1000 }
  }
  // spots / cpc / panels / production / …
  return { rate: gross, qty: 1 }
}

function rateFromGrossAndQty(
  buyType: string | null | undefined,
  gross: number,
  qty: number
): number {
  const bt = String(buyType || "").toLowerCase()
  if (!(gross > 0) || !(qty > 0)) return 0
  if (bt === "fixed_cost") return gross
  if (bt === "cpm") return (gross * 1000) / qty
  return gross / qty
}

/** C-373: spans that hold a projected card lump, so the carry can tell them from a saved quantity. */
export const projectedLumpSpans = new WeakSet<object>()

function ensureFirstWeekQty(
  row: LumpSumProjectableExpertRow,
  weekKeys: readonly string[],
  qty: number
): void {
  if (weekKeys.length === 0 || !(qty > 0)) return
  const first = weekKeys[0]!
  // C-373 A: a span over week 1 would hide a week-1 cell; the lump goes in the span instead.
  const spans = row.mergedWeekSpans ?? []
  const at = spans.findIndex((sp) => sp != null && sp.startWeekKey <= first && first <= sp.endWeekKey)
  if (at >= 0) {
    const sp = spans[at]!
    sp.totalQty = (Number.isFinite(sp.totalQty) ? sp.totalQty : 0) + qty
    projectedLumpSpans.add(sp)
    return
  }
  const existing = row.weeklyValues[first]
  const prev =
    existing === "" || existing === undefined ? 0 : Number(existing)
  row.weeklyValues[first] = prev + qty
}

const warnedUnplacedLineIds = new Set<string>()

function warnUnplacedDatedBursts(row: LumpSumProjectableExpertRow): void {
  const lineId = String(row.sourceLineItemId || row.id || "unknown")
  if (warnedUnplacedLineIds.has(lineId)) return
  warnedUnplacedLineIds.add(lineId)
  console.warn(
    `Dated bursts were not placed on the schedule grid for line ${lineId}`
  )
}

/** First-week filler is only for a row that has no dated quantity to place. */
function placeFirstWeekQtyIfUndated(
  row: LumpSumProjectableExpertRow,
  weekKeys: readonly string[],
  qty: number
): void {
  if (row.hasDatedBursts) {
    warnUnplacedDatedBursts(row)
    return
  }
  ensureFirstWeekQty(row, weekKeys, qty)
}

/**
 * When card gross &gt; 0 but rate×qty would show $0, set unitRate and (if needed)
 * a flight qty so schedule gross == card gross.
 * Mutates rows in place and returns the same array.
 */
export function projectLumpSumCardBudgetsOntoExpertRows<
  T extends LumpSumProjectableExpertRow,
>(
  rows: T[],
  weekKeys: readonly string[],
  options?: {
    /**
     * B35 (C-168 (d)): a `package` row with no quantity keeps 0. No rate or
     * quantity is projected from the card budget, so the grid never invents a
     * quantity; Apply then generates no bursts for it and keeps the card's
     * (`preservePreviousBurstsIfApplyWouldZeroBudget`). Press and programmatic grids.
     */
    keepZeroPackageQty?: boolean
  }
): T[] {
  for (const row of rows) {
    const cardGross = parseBurstMoney(row.grossCost)
    if (!(cardGross > 0)) continue
    if (
      options?.keepZeroPackageQty &&
      String(row.buyType || "").trim().toLowerCase() === "package" &&
      !(expertRowQuantitySum(row, weekKeys) > 0)
    ) {
      continue
    }

    const raw = expertRowGrossCost(row, weekKeys)
    // Already reflects money (allow 1¢ float).
    if (raw > 0 && Math.abs(raw - cardGross) < 0.02) continue
    // Has meaningful schedule money already — don't clobber intentional edits.
    if (raw > 0.02) continue

    const qty = expertRowQuantitySum(row, weekKeys)
    const rate = parseRate(row.unitRate)

    if (rate > 0 && qty > 0) {
      // Rate+qty present but raw still 0 (e.g. bonus) — leave alone.
      continue
    }

    if (rate <= 0 && qty > 0) {
      row.unitRate = rateFromGrossAndQty(row.buyType, cardGross, qty)
      continue
    }

    if (rate > 0 && qty <= 0) {
      const bt = String(row.buyType || "").toLowerCase()
      const needQty =
        bt === "cpm" ? (cardGross * 1000) / rate : cardGross / rate
      if (Number.isFinite(needQty) && needQty > 0) {
        placeFirstWeekQtyIfUndated(
          row,
          weekKeys,
          Math.round(needQty) || needQty
        )
      }
      continue
    }

    // No rate, no qty — classic lump-sum card entry.
    const projected = rateAndQtyForCardGross(row.buyType, cardGross)
    row.unitRate = projected.rate
    if (projected.qty > 0) {
      let spanQty = 0
      for (const sp of row.mergedWeekSpans ?? []) {
        if (!sp) continue
        if (Number.isFinite(sp.totalQty)) spanQty += sp.totalQty
      }
      if (!(spanQty > 0)) {
        placeFirstWeekQtyIfUndated(row, weekKeys, projected.qty)
      }
    }
  }
  return rows
}

export function sumBurstsBudgetMoney(
  bursts: ReadonlyArray<{ budget?: unknown }> | null | undefined
): number {
  if (!bursts?.length) return 0
  return bursts.reduce((s, b) => s + parseBurstMoney(b.budget), 0)
}

/**
 * Safety floor: never let Apply replace a non-zero card budget with empty/zero
 * bursts from an unallocated expert grid.
 *
 * Bonus / package_inclusions always generate budget 0 — that is the intended
 * answer, so the floor must not restore previous bursts for those buy types.
 * `generatedBuyType` is the GENERATED line's buy type (optional so callers
 * that omit it keep the non-bonus floor exactly).
 */
export function preservePreviousBurstsIfApplyWouldZeroBudget<
  B extends { budget?: unknown },
>(
  generated: B[] | undefined,
  previous: B[] | undefined,
  generatedBuyType?: string | null,
): B[] {
  const gen = generated ?? []
  const prev = previous ?? []
  if (isZeroMoneyBuyType(generatedBuyType)) {
    return gen
  }
  const prevTotal = sumBurstsBudgetMoney(prev)
  const genTotal = sumBurstsBudgetMoney(gen)
  if (prevTotal > 0 && genTotal <= 0) {
    return prev
  }
  return gen
}

type ApplyBurst = {
  budget?: unknown
  calculatedValue?: unknown
  startDate?: unknown
  endDate?: unknown
}

function burstDay(value: unknown): string {
  if (value instanceof Date || typeof value === "string") return formatBurstDateLocal(value)
  return ""
}

function burstQty(b: ApplyBurst): number {
  const n = Number(b.calculatedValue)
  return Number.isFinite(n) ? n : 0
}

/** Civil-day overlap (Sydney), inclusive. A burst with no readable dates overlaps nothing. */
function burstsOverlap(a: ApplyBurst, b: ApplyBurst): boolean {
  const as = burstDay(a.startDate)
  const ae = burstDay(a.endDate) || as
  const bs = burstDay(b.startDate)
  const be = burstDay(b.endDate) || bs
  if (!as || !bs) return false
  return as <= be && bs <= ae
}

/**
 * B35fix (B35 review L2, C-168): Apply on a `package` line in the press and
 * programmatic grids keeps each card burst that has money and quantity 0.
 *
 * The grid opens such a burst as 0 (C-168 (d)), so it generates no burst for
 * it, and the per-line floor above only steps in when the whole line would be
 * $0. Without this a line with a $750 burst at quantity 0 and a $500 burst at
 * quantity 2 (rate $250) came back as $500.
 *
 * - A zero-quantity card burst is kept as it was (its own budget and dates; no
 *   fee or quantity worked out here) unless the grid now has quantity over its
 *   dates that no other card burst had there: a quantity typed into that
 *   week, which then prices as quantity x rate in its place.
 * - Bursts with a quantity come from the grid as before (quantity x rate).
 * - Other buy types, a line the grid priced at $0 (the floor keeps the card),
 *   and lines with no such burst: the generated bursts as they are.
 *
 * Returns the generated bursts with the kept card bursts added, in start date order.
 */
export function keepZeroQuantityPackageBurstsOnApply<B extends ApplyBurst>(
  generated: B[] | undefined,
  previous: B[] | undefined,
  generatedBuyType?: string | null,
): B[] {
  const gen = generated ?? []
  if (String(generatedBuyType || "").trim().toLowerCase() !== "package") return gen
  const prev = previous ?? []
  if (!(sumBurstsBudgetMoney(gen) > 0)) return gen
  const zeroBursts = prev.filter((b) => !(burstQty(b) > 0) && parseBurstMoney(b.budget) !== 0)
  if (zeroBursts.length === 0) return gen
  const quantityBursts = prev.filter((b) => burstQty(b) > 0)
  const kept = zeroBursts.filter((z) => {
    const typedOver = gen.some((g) => burstsOverlap(g, z))
    if (!typedOver) return true
    // A card quantity burst shares these dates: the grid can't tell the two
    // apart, so the quantity there is that burst's and the zero burst stays.
    return quantityBursts.some((q) => burstsOverlap(q, z))
  })
  if (kept.length === 0) return gen
  return [...gen, ...kept].sort((a, b) => burstDay(a.startDate).localeCompare(burstDay(b.startDate)))
}
