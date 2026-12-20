/**
 * Checks for the Retainers routes' bodies (trust boundary). Pure. Amounts arrive in dollars
 * (ex GST) and leave as integer cents; months are YYYY-MM.
 */
import type { RetainerFrequency } from "./schedule"
import { toCents } from "@/lib/money"

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH_RE.test(v)
export const isFrequency = (v: unknown): v is RetainerFrequency => v === "monthly" || v === "quarterly" || v === "annual"

/** Dollars to whole cents, or null when not a finite amount from 0 to $10m. */
export function dollarsToCentsOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return null
  return toCents(n)
}

export const textOrNull = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)
export const intOrNull = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null)

/** The amount part of a body: amount and at-risk in dollars; at risk is at most the amount. */
export function amountInput(b: Record<string, unknown>): { amountCents: number; atRiskCents: number } | string {
  const amountCents = dollarsToCentsOrNull(b.amount)
  const atRiskCents = b.atRisk == null || b.atRisk === "" ? 0 : dollarsToCentsOrNull(b.atRisk)
  if (amountCents === null || amountCents <= 0) return "The amount must be more than $0."
  if (atRiskCents === null || atRiskCents > amountCents) return "The amount at risk must be from $0 to the amount."
  return { amountCents, atRiskCents }
}
