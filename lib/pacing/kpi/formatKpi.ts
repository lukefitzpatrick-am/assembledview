import type { KpiComparison } from "./computeKpiStatus"
import { formatStoredDecimalAsPercent } from "@/lib/kpi/percentUnits"

/**
 * Formats a decimal ratio (0.014) as a percentage string ("1.40%").
 * Returns "—" (em-dash) for null/undefined.
 *
 * Assumes decimal storage (AV-25 v2) — no magnitude heuristic.
 */
export function formatRatioAsPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—"
  return formatStoredDecimalAsPercent(value)
}

/**
 * Display label for a KPI metric key.
 */
export function labelForMetric(metric: KpiComparison["metric"]): string {
  switch (metric) {
    case "ctr":
      return "CTR"
    case "conversionRate":
      return "Conversion Rate"
  }
}
