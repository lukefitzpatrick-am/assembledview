/**
 * D5 step 1 (naming review, Luke 7 Dec): the Unmapped list for one plan. A row
 * belongs to the plan when its name or campaign name carries the plan number, or
 * its suggestion or current id is on that plan. Only rows unmatched for
 * PLAN_CHECK_AFTER_DAYS or more show, so a line on its first day is not flagged
 * before the platform name settles.
 * Pure and client-safe.
 */
import { mbaTokensInText, parseLineId } from "@/lib/mediaplan/lineIdInName"
import { daysUnmatched, type UnmappedDeliveryRow } from "./unmappedDelivery"

export const PLAN_CHECK_AFTER_DAYS = 2

export function rowBelongsToPlan(
  row: Pick<UnmappedDeliveryRow, "name" | "campaignName" | "suggestion" | "currentLineItemId">,
  mbaNumber: string,
): boolean {
  const mba = mbaNumber.trim().toLowerCase()
  if (!mba) return false
  return (
    mbaTokensInText(row.name).includes(mba) ||
    mbaTokensInText(row.campaignName).includes(mba) ||
    (row.suggestion.mba ?? "").toLowerCase() === mba ||
    parseLineId(row.currentLineItemId)?.mba === mba
  )
}

export function unmatchedDeliveryForPlan<T extends UnmappedDeliveryRow>(
  rows: readonly T[],
  mbaNumber: string,
  todayISO: string,
  afterDays: number = PLAN_CHECK_AFTER_DAYS,
): T[] {
  return rows
    .filter((row) => rowBelongsToPlan(row, mbaNumber) && daysUnmatched(row, todayISO) >= afterDays)
    .sort((a, b) => b.spend - a.spend)
}
