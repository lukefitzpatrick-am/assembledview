/**
 * Extra fees (Q1006-Q1011): fixed dollar fees on a plan version that are added
 * into the fee total. They are not line items and not a percentage of media.
 * Each one bills in one month, or is spread evenly across the campaign months.
 * Stored on `media_plan_versions.extra_fees`; money in integer cents.
 */

import { z } from "zod"

import type { BillingMonth } from "@/lib/billing/types"
import { formatAUD } from "@/lib/format/money"
import { fromCents, parseMoney, toCents } from "@/lib/money"

/** Most extra fees one plan version may hold. */
export const EXTRA_FEES_MAX = 20

/** $10,000,000 in cents: a typo guard, not a business limit. */
const EXTRA_FEE_MAX_CENTS = 1_000_000_000

export const extraFeeSchema = z
  .object({
    /** Stable row key for the form; never a line_item_id. */
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1, "Give the extra fee a description").max(120),
    amountCents: z
      .number()
      .int()
      .positive("An extra fee must be more than $0")
      .max(EXTRA_FEE_MAX_CENTS),
    /** `YYYY-MM` to bill in that month; null spreads it across the campaign months. */
    month: z
      .string()
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
      .nullable(),
  })
  .strict()

export type ExtraFee = z.infer<typeof extraFeeSchema>

export const extraFeesSchema = z
  .array(extraFeeSchema)
  .max(EXTRA_FEES_MAX)
  .refine((fees) => new Set(fees.map((f) => f.id)).size === fees.length, "Each extra fee needs its own id")

/** Read a stored or posted value. Anything that does not parse is no extra fees. */
export function readExtraFees(raw: unknown): ExtraFee[] {
  const parsed = extraFeesSchema.safeParse(raw)
  return parsed.success ? parsed.data : []
}

export function extraFeesTotalCents(fees: readonly ExtraFee[]): number {
  return fees.reduce((s, f) => s + f.amountCents, 0)
}

/**
 * Cents per ISO month (`YYYY-MM`). A picked month bills in that month, even
 * outside the campaign (as a prebill month does). A spread fee splits evenly
 * over the campaign months in whole cents, the remainder on the last month.
 */
export function extraFeeCentsByMonth(
  fees: readonly ExtraFee[],
  campaignMonths: readonly string[]
): Map<string, number> {
  const byMonth = new Map<string, number>()
  const add = (month: string, cents: number) => {
    if (cents !== 0) byMonth.set(month, (byMonth.get(month) ?? 0) + cents)
  }
  for (const fee of fees) {
    if (fee.month != null) {
      add(fee.month, fee.amountCents)
      continue
    }
    // Every compute has at least one campaign month; with none there is nowhere to spread to.
    const n = campaignMonths.length
    if (n === 0) continue
    const each = Math.floor(fee.amountCents / n)
    campaignMonths.forEach((month, i) =>
      add(month, i === n - 1 ? fee.amountCents - each * (n - 1) : each)
    )
  }
  return byMonth
}

/**
 * The months with their extra fees taken back out of the fee and total, for
 * the plan editor's billing window, which bills line fees only and shows the
 * extra fees on their own row.
 */
export function withoutExtraFees(months: readonly BillingMonth[]): BillingMonth[] {
  return months.map((month) => {
    const extra = parseMoney(month.extraFees) ?? 0
    if (extra === 0) {
      if (month.extraFees === undefined) return month
      const { extraFees: _drop, ...rest } = month
      return rest
    }
    const { extraFees: _drop, ...rest } = month
    const less = (v: string | undefined) => formatAUD(fromCents(toCents(parseMoney(v) ?? 0) - toCents(extra)))
    return { ...rest, feeTotal: less(month.feeTotal), totalAmount: less(month.totalAmount) }
  })
}

type MonthBound = Date | string | null | undefined

function isoMonthOf(v: MonthBound): string | undefined {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return undefined
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}`
  }
  const m = typeof v === "string" ? /^(\d{4}-(0[1-9]|1[0-2]))/.exec(v.trim()) : null
  return m ? m[1] : undefined
}

/**
 * `YYYY-MM` for each calendar month from the campaign start to end, in order.
 * Dates are local; strings are read from their `YYYY-MM` prefix. Every caller
 * spreads over these same months, so a spread fee lands the same everywhere.
 */
export function campaignIsoMonths(start: MonthBound, end: MonthBound): string[] {
  const a = isoMonthOf(start)
  const b = isoMonthOf(end)
  if (!a || !b) return []
  const out: string[] = []
  let [y, m] = a.split("-").map(Number)
  while (out.length < 120) {
    const iso = `${y}-${String(m).padStart(2, "0")}`
    if (iso > b) break
    out.push(iso)
    if (++m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** What a fee compute needs: the version's extra fees and its campaign months for a spread. */
export type ExtraFeesInput = { fees: readonly ExtraFee[]; campaignMonths: readonly string[] }

export function extraFeesInput(fees: readonly ExtraFee[], start: MonthBound, end: MonthBound): ExtraFeesInput {
  return { fees, campaignMonths: campaignIsoMonths(start, end) }
}

/** Sum of the `extraFees` part over a persisted billing schedule's months, in cents. */
export function scheduleExtraFeesCents(schedule: unknown): number {
  if (!Array.isArray(schedule)) return 0
  return schedule.reduce(
    (s: number, e) => s + toCents(parseMoney((e as { extraFees?: unknown } | null)?.extraFees as string) ?? 0),
    0
  )
}

/** Extra fees by schedule month (`January 2026` to dollars), from months the fee compute filled. */
export function extraFeesByScheduleMonth(months: readonly BillingMonth[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const m of months) {
    const v = parseMoney(m.extraFees) ?? 0
    if (v !== 0) out[m.monthYear] = v
  }
  return out
}
