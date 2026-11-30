import {
  deliverySourceLookupKey,
  lookupActiveDeliverySource,
} from "@/lib/delivery/deliverySourceMap"
import type { TrackingType } from "@/lib/delivery/trackingType"

const OFFLINE_SOURCE_TABLES = new Set([
  "media_plan_television",
  "media_plan_radio",
  "media_plan_newspaper",
  "media_plan_magazines",
  "media_plan_ooh",
  "media_plan_cinema",
])

const DIGITAL_SOURCE_TABLES = new Set([
  "media_plan_digi_display",
  "media_plan_digi_video",
  "media_plan_digi_audio",
  "media_plan_digi_bvod",
  "media_plan_prog_display",
  "media_plan_prog_video",
  "media_plan_prog_audio",
  "media_plan_prog_bvod",
  "media_plan_prog_ooh",
])

function isValueAddBuyType(buyType: string | null | undefined): boolean {
  const bt = String(buyType ?? "").trim().toLowerCase()
  return bt === "bonus" || bt === "package_inclusions"
}

export type AssumeSpendLine = {
  buyType: string | null
  sourceTable: string
  noAdserving: boolean
  publisher: string | null
  platform: string | null
  deliveryMediaCents: number
  /** S7 part 2: the line's own tracking type when pacing reads it (`pacingTrackingOverride`), else null. */
  trackingOverride?: TrackingType | null
}

/** Impressions, clicks, or spend above 0. Results and views alone are not presence. */
export function hasPositiveDelivery(metrics: {
  impressions?: number | null
  clicks?: number | null
  spend?: number | null
}): boolean {
  const positive = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value > 0
  return positive(metrics.impressions) || positive(metrics.clicks) || positive(metrics.spend)
}

/**
 * True when the snapshot rule says assume.
 * Snowflake fact rows are not visible here. The warehouse procedure deletes
 * assumed_spend rows when a line gains pacing, search, or social facts.
 */
export function assumeSpendForSnapshotLine(args: AssumeSpendLine): boolean {
  if (isValueAddBuyType(args.buyType)) return false
  if (!(args.deliveryMediaCents > 0)) return false
  if (args.trackingOverride) return args.trackingOverride === "assumed"
  if (OFFLINE_SOURCE_TABLES.has(args.sourceTable)) return true
  return isNoSourceDigitalLine(args)
}

/** A digital line with No Ad Serving and no active delivery source: nothing reports its delivery. */
export function isNoSourceDigitalLine(
  args: Pick<AssumeSpendLine, "sourceTable" | "noAdserving" | "publisher" | "platform">,
): boolean {
  if (!DIGITAL_SOURCE_TABLES.has(args.sourceTable) || !args.noAdserving) return false
  return (
    lookupActiveDeliverySource(deliverySourceLookupKey(args.publisher, args.platform), undefined, args.sourceTable) ==
    null
  )
}

/**
 * App pacing. The snapshot rule, and no delivery row through the as-of date.
 * `deliveryPresence` is impressions, clicks, or spend already loaded by the caller.
 */
export function isAssumedSpendLine(line: AssumeSpendLine, deliveryPresence: boolean): boolean {
  // A line the planner marked Assumed paces on its plan; its fact readers leave it out.
  if (deliveryPresence && line.trackingOverride !== "assumed") return false
  return assumeSpendForSnapshotLine(line)
}
