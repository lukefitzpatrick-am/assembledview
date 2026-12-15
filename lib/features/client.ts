/**
 * Browser reads of feature switches. The root layout sends the snapshot
 * (ServerAuthScope -> ClientRoot -> setClientFeatureSnapshot) before any
 * child renders, so plain function calls in client code see the live value.
 *
 * Before the snapshot arrives (tests, or code outside the app shell) the
 * build-time NEXT_PUBLIC_ value is the fallback, read with literal names so
 * Next can inline them. New switches don't need one.
 */
import type { ClientFeatureKey } from "./registry"
import { featureDefinition } from "./registry"

let snapshot: Partial<Record<ClientFeatureKey, boolean>> | null = null

export function setClientFeatureSnapshot(next: Partial<Record<ClientFeatureKey, boolean>> | null): void {
  snapshot = next
}

function buildTimeFallback(key: ClientFeatureKey): boolean {
  // No switch left has a build-time env: its default.
  return featureDefinition(key)?.defaultOn ?? false
}

export function clientFeatureOn(key: ClientFeatureKey): boolean {
  const v = snapshot?.[key]
  return typeof v === "boolean" ? v : buildTimeFallback(key)
}
