import assert from "node:assert/strict"
import { test } from "node:test"

import { isCreativePerformanceEnabled } from "@/lib/creative/performance/featureFlag"

test("creative performance is on for every client (the switch is retired)", async () => {
  assert.equal(await isCreativePerformanceEnabled("golf-australia", {}), true)
  assert.equal(await isCreativePerformanceEnabled("jayco", { FEATURE_CREATIVE_PERFORMANCE: "off" }), true)
})
