import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import type { PlatformLevel } from "./platformLevels"

/** A line card plus its Media filter value (search, social, display, video, ...) and platform levels. */
export type PacingLine = LineCardModel & { mediaType: string; levels?: PlatformLevel[] }

export type PacingLinesResponse = {
  asOfDate: string
  countToDate: string
  lines: PacingLine[]
}
