/**
 * Server read of the delivery-reader switches (see ./deliveryFlags.ts).
 * A failed read gives DELIVERY_FLAGS_DEFAULT, logged.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"
import type { FeatureKey } from "@/lib/features/registry"

import { DELIVERY_FLAGS_DEFAULT, type DeliveryFlags } from "./deliveryFlags"

type Reader = (key: FeatureKey) => Promise<boolean>

export async function readDeliveryFlags(read: Reader = (key) => isFeatureOn(key)): Promise<DeliveryFlags> {
  try {
    const [pacingReadsTrackingType, pacedLinesBasis] = await Promise.all([
      read("pacing_reads_tracking_type"),
      read("pacing_paced_lines_basis"),
    ])
    return {
      ...DELIVERY_FLAGS_DEFAULT,
      pacingReadsTrackingType,
      pacedLinesBasis,
    }
  } catch (err) {
    console.warn("[delivery] switch read failed; using defaults", err)
    return { ...DELIVERY_FLAGS_DEFAULT }
  }
}
