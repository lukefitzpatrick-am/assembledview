/**
 * Delivery-reader switches, read once per request and passed down as plain
 * booleans, so pure readers stay synchronous and testable.
 *
 * - packageNoUnitTarget, fixedCostReportNet, fixedCostFromDate, oneNetMedia:
 *   their switches are retired (always on). The fields stay so pure readers
 *   keep their signatures (shortcut: true everywhere, remove the fields in a
 *   later tidy).
 * - pacingReadsTrackingType: `pacing_reads_tracking_type` (S7 part 2, C-390):
 *   a line's own tracking type decides what pacing reads for it.
 * - pacedLinesBasis: `pacing_paced_lines_basis` (S8): campaign pacing counts
 *   budget and expected over the lines it reads, the same scope as delivered.
 *
 * The registry's `requires` is resolved by `isFeatureOn` and the browser
 * snapshot, so each flag is one switch read.
 */
import { clientFeatureOn } from "@/lib/features/client"

export type DeliveryFlags = {
  packageNoUnitTarget: boolean
  fixedCostReportNet: boolean
  fixedCostFromDate: boolean
  oneNetMedia: boolean
  pacingReadsTrackingType: boolean
  pacedLinesBasis: boolean
}

/** What a failed switch read gives: the retired switches stay on, the rest are off. */
export const DELIVERY_FLAGS_DEFAULT: DeliveryFlags = Object.freeze({
  packageNoUnitTarget: true,
  fixedCostReportNet: true,
  fixedCostFromDate: true,
  oneNetMedia: true,
  pacingReadsTrackingType: false,
  pacedLinesBasis: false,
})

/** Browser read (the root layout's switch snapshot). On the server it is the default (off). */
export function deliveryFlagsFromClient(): DeliveryFlags {
  return {
    packageNoUnitTarget: true,
    fixedCostReportNet: true,
    fixedCostFromDate: true,
    oneNetMedia: true,
    pacingReadsTrackingType: clientFeatureOn("pacing_reads_tracking_type"),
    pacedLinesBasis: clientFeatureOn("pacing_paced_lines_basis"),
  }
}
