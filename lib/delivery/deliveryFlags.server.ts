/** Server read of the delivery flags (see ./deliveryFlags.ts): all fixed on. */
import "server-only"

import { DELIVERY_FLAGS_DEFAULT, type DeliveryFlags } from "./deliveryFlags"

export async function readDeliveryFlags(): Promise<DeliveryFlags> {
  return { ...DELIVERY_FLAGS_DEFAULT }
}
