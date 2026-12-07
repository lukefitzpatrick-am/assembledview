import assert from "node:assert/strict"
import test from "node:test"

import { persistPlanKpis, planKpiMediaPairs } from "../planKpis"
import { PLAN_CHANNEL_KEYS } from "../planChannels"

const channels = Object.fromEntries(PLAN_CHANNEL_KEYS.map((k) => [k, { items: [`${k}-export`], mediaLineItems: [`${k}-media`] }])) as any

test("media pairs cover every channel by billing key", () => {
  const media = Object.fromEntries(PLAN_CHANNEL_KEYS.map((k) => [k, [`${k}-saved`]])) as any
  const pairs = planKpiMediaPairs(media, channels)
  assert.equal(Object.keys(pairs).length, 20)
  assert.deepEqual(pairs.digiDisplay, { media: ["digiDisplay-saved"], export: ["digiDisplay-export"] })
})

test("no identity refuses with a toast and writes nothing", async () => {
  const toasts: string[] = []
  let saved = false
  const result = await persistPlanKpis({ rows: [], identity: null, channels, toast: (t) => toasts.push(t.title), onSaved: () => (saved = true) })
  assert.equal(result.status, "error")
  assert.deepEqual(toasts, ["Could not save KPIs"])
  assert.equal(saved, false)
})
