import { formatMoney } from "@/lib/format/money"
import { formatRatioAsPercent } from "@/lib/pacing/kpi/formatKpi"
import type { LineCardKpi, LineCardKpiSource } from "./lineCardTypes"
import type { SingleKpiStatus } from "@/lib/pacing/kpi/computeKpiStatus"

export function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return new Intl.NumberFormat("en-AU", { maximumFractionDigits: 0 }).format(value)
}

export function formatWholeMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return formatMoney(value, { decimals: 0 })
}

export function formatRateMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return formatMoney(value, { decimals: 2 })
}

export function kpiChip(input: {
  label: string
  delivered: string
  target: string | null
  source: LineCardKpiSource
  status: SingleKpiStatus | null
}): LineCardKpi {
  return {
    label: input.label,
    delivered: input.delivered,
    target: input.target ?? "",
    source: input.source,
    status: input.status,
  }
}

export function ratioOrDash(value: number | null | undefined): string {
  return formatRatioAsPercent(value)
}
