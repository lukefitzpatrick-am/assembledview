/**
 * KPI-bar self-consistency (dashboard Task 2).
 *
 * BUG this replaces: "Total spend" (server `clientData.totalSpend` — an FY-windowed
 * delivery-schedule total) and "Budget utilized" (client `Σ spentAmount / Σ totalBudget`,
 * computed over an *unfiltered* campaign set) pulled from two unrelated bases, so the two
 * tiles could show numbers with no arithmetic relationship (e.g. "$55K" next to "85%").
 *
 * Fix (Option B — see `.superpowers/sdd/task-2-brief.md`): both tiles now derive from THIS one
 * computation — the same campaign set (booked / approved / completed, matching the
 * `deliveryScheduleByMBA` filter in `lib/api/dashboard/client.ts`) and the same planned-spend
 * basis (`spentAmount`, the per-campaign expected-spend-to-date figure already used on campaign
 * With a date range (FX-1), Plan committed is elapsed-in-range ÷ planned-in-range:
 * to-date clamps through min(rangeEnd, today); the denominator uses the full window.
 * Clamping both to the same window made the percentage always 100%.
 *
 * TODO(Task 3 — Delivered tile): once a real Snowflake-backed "delivered" read exists on this
 * branch, add a parallel `computeDeliveredTotals` (or extend this module) and surface a
 * `deliveredToDate` figure on a new "Delivered" KPI tile. Option A (both tiles on the delivered
 * basis) becomes viable at that point — do not conflate delivered with planned here in the
 * meantime; the entire point of "Planned to date" is that it is NOT a delivered/actuals number.
 */

import { clampMonthlyAmountsToRange } from "@/lib/dashboard/clientDateRange"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { mbaJoinKey } from "@/lib/mediaplan/mbaNumber"

/** Client-safe mirror of `isBookedApprovedCompleted` (`lib/api/dashboard/shared.ts`).
 * Commercial inclusion only (booked|approved|completed) — not tip picking.
 *
 * Three questions (never the same call):
 *   - which version is live      → publication (`published_at` / resolveDashboardLiveVersionRow)
 *   - does this campaign count   → commercial status (this predicate)
 *   - where is it in time        → resolveCampaignPhase
 *
 * Tip resolution lives in `resolveDashboardLiveVersionRow` on the server aggregation path.
 * Duplicated rather than imported from `lib/api/dashboard/shared.ts` so this
 * client-safe module stays free of the dashboard helper graph. Keep this predicate
 * in sync with `lib/api/dashboard/shared.ts#isBookedApprovedCompleted`. */
export function isPlannedBasisCampaignStatus(status: string | null | undefined): boolean {
  const normalized = typeof status === "string" ? status.trim().toLowerCase() : ""
  return normalized === "booked" || normalized === "approved" || normalized === "completed"
}

/**
 * Per MBA, the highest-version plan that counts commercially (booked | approved | completed).
 * A newer draft or planned version does not hide it. A newer cancelled version does (C-30):
 * a cancelled campaign has no live row.
 */
export function pickHighestPlannedBasisVersionPerMba<
  T extends { mp_mba_number: string; mp_version: number | string; mp_campaignstatus: string },
>(plans: readonly T[]): T[] {
  const byMba = new Map<string, T[]>()
  for (const plan of plans) {
    const key = mbaJoinKey(plan.mp_mba_number)
    if (!key) continue
    const list = byMba.get(key) ?? []
    list.push(plan)
    byMba.set(key, list)
  }
  const version = (p: T) => Number(p.mp_version) || 0
  const out: T[] = []
  for (const [, group] of byMba) {
    const eligible = group.filter((p) => isPlannedBasisCampaignStatus(p.mp_campaignstatus))
    if (eligible.length === 0) continue
    const best = eligible.reduce((a, b) => (version(a) >= version(b) ? a : b))
    const cancelledLater = group.some(
      (p) => p.mp_campaignstatus?.trim().toLowerCase() === "cancelled" && version(p) > version(best),
    )
    if (!cancelledLater) out.push(best)
  }
  return out
}

/**
 * Expected figure on a client-hub card. Positive finite expected-to-date only.
 * A missing or $0 delivery schedule stays absent, including on a completed card.
 * Callers must not substitute the campaign budget.
 */
export function dashboardCardSpentAmount(
  expectedSpendToDate: number | null | undefined,
): number | null {
  if (
    typeof expectedSpendToDate === "number" &&
    Number.isFinite(expectedSpendToDate) &&
    expectedSpendToDate > 0
  ) {
    return expectedSpendToDate
  }
  return null
}

/** True when every booked/approved/completed campaign has no delivery-schedule months. */
export function expectedTileUsesCampaignBudget(campaigns: PlannedBasisCampaign[]): boolean {
  const inScope = campaigns.filter((campaign) => isPlannedBasisCampaignStatus(campaign.rawStatus))
  return inScope.length > 0 && inScope.every((campaign) => !(campaign.months && campaign.months.length > 0))
}

export type PlannedMonthAmount = {
  yearMonth: string
  amount: number
  /** Platform-channel slice of `amount`. Absent on an older payload. */
  platformAmount?: number
}

export type PlannedBasisCampaign = {
  /** Normalized campaign status (already lowercase/trimmed server-side via `normalizeStatus`). */
  rawStatus: string | null | undefined
  /** Per-campaign expected spend to date. Null when the schedule has no positive media — never the campaign budget. */
  spentAmount: number | null
  totalBudget: number
  /** Delivery-schedule months; with a range, to-date clamps through today and budget uses the full window. */
  months?: PlannedMonthAmount[]
}

export type PlannedSpendRange = {
  rangeStartISO: string
  rangeEndISO: string
  /** Civil today `YYYY-MM-DD`. Tests inject; production uses Melbourne today. */
  todayISO?: string
}

export type PlannedSpendTotals = {
  /** Elapsed planned dollars (to-date, or in-range through today). "Planned to date". */
  plannedToDate: number
  /** Full planned dollars (campaign budget, or everything planned inside the range). */
  plannedBudget: number
  /** `plannedToDate / plannedBudget * 100` — Plan committed. */
  budgetUtilizedPct: number
  /**
   * Platform-channel slice of `plannedToDate`, clamped on the same to-date window.
   * Null when no in-scope month row carries `platformAmount` (older payload, or no range).
   */
  platformToDate: number | null
}

/**
 * Booked/approved/completed only. Without a range: `spentAmount / totalBudget`.
 * With a range and month amounts: planned-to-date is months clamped to `[rangeStart, min(rangeEnd, today)]`;
 * planned budget is the same months clamped to `[rangeStart, rangeEnd]`. A range entirely
 * in the past → 100%; entirely in the future → 0%; straddling today → partial.
 * With a range and no month amounts, to-date is `spentAmount ?? 0` (a $0 schedule stays $0)
 * and the denominator stays `totalBudget`.
 */
export function computePlannedSpendTotals(
  campaigns: PlannedBasisCampaign[],
  range?: PlannedSpendRange,
): PlannedSpendTotals {
  const inScope = campaigns.filter((campaign) => isPlannedBasisCampaignStatus(campaign.rawStatus))
  const todayISO = range?.todayISO ?? getMelbourneTodayISO()
  let plannedToDate = 0
  let platformSum = 0
  let sawPlatform = false
  for (const campaign of inScope) {
    if (range && campaign.months?.length) {
      const toDateEnd = todayISO < range.rangeEndISO ? todayISO : range.rangeEndISO
      plannedToDate += clampMonthlyAmountsToRange(campaign.months, range.rangeStartISO, toDateEnd)
      if (campaign.months.some((month) => typeof month.platformAmount === "number")) {
        sawPlatform = true
        platformSum += clampMonthlyAmountsToRange(
          campaign.months,
          range.rangeStartISO,
          toDateEnd,
          "platformAmount",
        )
      }
      continue
    }
    plannedToDate += campaign.spentAmount ?? 0
  }
  const plannedBudget = inScope.reduce((sum, campaign) => {
    if (range && campaign.months?.length) {
      return sum + clampMonthlyAmountsToRange(campaign.months, range.rangeStartISO, range.rangeEndISO)
    }
    return sum + campaign.totalBudget
  }, 0)
  const budgetUtilizedPct = plannedBudget > 0 ? (plannedToDate / plannedBudget) * 100 : 0
  return {
    plannedToDate,
    plannedBudget,
    budgetUtilizedPct,
    platformToDate: sawPlatform ? platformSum : null,
  }
}
