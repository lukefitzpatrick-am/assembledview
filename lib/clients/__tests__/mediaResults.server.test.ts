import assert from "node:assert/strict"
import test from "node:test"

import { trafficRows } from "@/lib/clients/mediaResults.server"

test("trafficRows folds GA4 source / medium rows into channels per month", () => {
  const rows = trafficRows([
    { MONTH: "2026-11-01", SESSION_SOURCE: "google", SESSION_MEDIUM: "cpc", SESSIONS: 100, KEY_EVENTS: 5 },
    { MONTH: "2026-11-01", SESSION_SOURCE: "bing", SESSION_MEDIUM: "cpc", SESSIONS: 20, KEY_EVENTS: 1 },
    { MONTH: "2026-11-01", SESSION_SOURCE: "google", SESSION_MEDIUM: "organic", SESSIONS: 300, KEY_EVENTS: 2 },
    { MONTH: "2026-12-01", SESSION_SOURCE: "facebook", SESSION_MEDIUM: "paid_social", SESSIONS: 40, KEY_EVENTS: null },
  ])
  assert.deepEqual(rows, [
    { month: "2026-11-01", channel: "Search", sessions: 120, keyEvents: 6 },
    { month: "2026-11-01", channel: "Organic and other", sessions: 300, keyEvents: 2 },
    { month: "2026-12-01", channel: "Social", sessions: 40, keyEvents: 0 },
  ])
})
