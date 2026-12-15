import type { DeliveryStatus } from "./statusColours"

/** One delivery figure against expected. Rendered by `NumbersRow` as a flat cell. */
export interface ProgressCardProps {
  title: string
  /** Hover copy for the title (e.g. modelled-spend explanation). */
  titleTooltip?: string
  /** Big number, already formatted (e.g. "$35,763.47"). */
  value: string
  /** Subtext, e.g. "Delivered $35,763.47 · Expected $40,000.00 to date · $70,093.00 planned in total". */
  detail: string
  /** Progress 0..1 (delivered ÷ expected for the selected window). Clamped internally. */
  progress: number
  /** Delivered ÷ expected × 100. When set, the % figure shows it unclamped. */
  pct?: number
  /** Expected for the selected window, in the card's unit. Read by channel coverage. */
  expected?: number
  /** Expected from campaign start to Melbourne yesterday, ignoring any date filter. */
  expectedToDate?: number
  /** Whole-line planned total, in the card's unit. Information only. */
  plannedTotal?: number
  /** Variance vs expected as a decimal, e.g. -0.3923. */
  variance: number
  varianceLabel?: string
  status: DeliveryStatus
  /** Optional sparkline points (numeric series). */
  sparkline?: number[]
  /** Optional dense mode for line-item scope. */
  dense?: boolean
  className?: string
}
