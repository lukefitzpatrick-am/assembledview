import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"

/** A line card plus its Media filter value (search, social, display, video, ...). */
export type PacingLine = LineCardModel & { mediaType: string }

export type PacingLinesResponse = {
  asOfDate: string
  countToDate: string
  lines: PacingLine[]
}
