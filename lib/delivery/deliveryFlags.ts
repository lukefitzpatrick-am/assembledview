/**
 * Delivery-reader flags, passed down as plain booleans so pure readers stay
 * synchronous and testable. Every switch behind them is retired (always on):
 * packageNoUnitTarget, fixedCostReportNet, fixedCostFromDate, oneNetMedia,
 * pacingReadsTrackingType (S7 part 2, C-390: a line's own tracking type
 * decides what pacing reads for it) and pacedLinesBasis (S8: campaign pacing
 * counts budget and expected over the lines it reads).
 * shortcut: the fields stay so readers keep their signatures; C-720 removes them.
 */

export type DeliveryFlags = {
  packageNoUnitTarget: boolean
  fixedCostReportNet: boolean
  fixedCostFromDate: boolean
  oneNetMedia: boolean
  pacingReadsTrackingType: boolean
  pacedLinesBasis: boolean
}

export const DELIVERY_FLAGS_DEFAULT: DeliveryFlags = Object.freeze({
  packageNoUnitTarget: true,
  fixedCostReportNet: true,
  fixedCostFromDate: true,
  oneNetMedia: true,
  pacingReadsTrackingType: true,
  pacedLinesBasis: true,
})

/** Browser read: the same fixed flags. */
export function deliveryFlagsFromClient(): DeliveryFlags {
  return { ...DELIVERY_FLAGS_DEFAULT }
}
