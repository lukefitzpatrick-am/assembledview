/**
 * R7: what Fill form on AVA's outline card sets on the create form. Pure. The
 * create page applies it with the same setters as the planner prefill. Line
 * items are not made here; the targets strip shows each channel's total.
 */
import type { AvaPlanOutline } from "@/lib/ava/tools/types"
import { parsePrefillYmd } from "@/lib/mediaplan/createPrefill"
import { fromCents } from "@/lib/money/cents"
import type { CreateTargetRow } from "@/lib/planning/mapEngineSplitToCreateTargets"

export type PlanOutlineFill = {
  clientId: string
  campaignName: string | null
  start: Date
  end: Date
  /** Dollars; null leaves the campaign budget as it is (budgets without fees). */
  budgetDollars: number | null
  toggles: string[]
  targets: CreateTargetRow[]
}

export function planOutlineFill(outline: AvaPlanOutline, knownKeys: ReadonlySet<string>): PlanOutlineFill {
  const start = parsePrefillYmd(outline.startDate)
  const end = parsePrefillYmd(outline.endDate)
  if (!start || !end) throw new Error("The outline's dates are not valid.")
  const lines = outline.lines.filter((l) => knownKeys.has(l.mpKey))
  // One target per channel: two lines on one channel add up.
  const byKey = new Map<string, number>()
  for (const l of lines) if (l.totalCents != null) byKey.set(l.mpKey, (byKey.get(l.mpKey) ?? 0) + l.totalCents)
  const sum = [...byKey.values()].reduce((a, b) => a + b, 0)
  return {
    clientId: String(outline.clientId),
    campaignName: outline.campaignName,
    start,
    end,
    // A channel this form lacks drops its line, so its money must not stay in the budget.
    budgetDollars:
      outline.campaignBudgetCents == null || lines.length !== outline.lines.length ? null : fromCents(outline.campaignBudgetCents),
    toggles: [...new Set(lines.map((l) => l.mpKey))],
    targets: [...byKey].map(([mp_key, cents]) => ({ mp_key, dollars: fromCents(cents), pct: sum > 0 ? (cents / sum) * 100 : 0 })),
  }
}
