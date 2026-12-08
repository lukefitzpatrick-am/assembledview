import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import type { PlatformLevel } from "./platformLevels"

/**
 * A line card plus its Media filter value (search, social, display, video, ...),
 * platform levels, and the last 14 days of delivery for the sparkline (spend,
 * or impressions on a counts-only line; set only where the daily rows add up
 * to the card).
 */
export type PacingLine = LineCardModel & { mediaType: string; levels?: PlatformLevel[]; recentDaily?: number[] }

export type PacingLinesResponse = {
  asOfDate: string
  countToDate: string
  lines: PacingLine[]
}
