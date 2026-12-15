import assert from "node:assert/strict"
import test from "node:test"

import { defaultEstimateMinutes, effectiveEstimate, sumEstimates } from "../estimateDefaults"

test("a set estimate wins, else the type's default", () => {
  assert.deepEqual(effectiveEstimate({ estimated_minutes: 45, category: "creative" }), { minutes: 45, isDefault: false })
  assert.deepEqual(effectiveEstimate({ estimated_minutes: null, category: "creative" }), { minutes: 180, isDefault: true })
  assert.equal(defaultEstimateMinutes(null), 60)
  assert.equal(defaultEstimateMinutes("bogus"), 60)
  assert.equal(sumEstimates([{ category: "admin" }, { estimated_minutes: 90 }]), 120)
})

test("task hours a week accept 0 to 80, else nothing", async () => {
  const { parseTaskHoursPerWeek } = await import("../estimateDefaults")
  assert.equal(parseTaskHoursPerWeek(37.5), 37.5)
  assert.equal(parseTaskHoursPerWeek("30"), 30)
  assert.equal(parseTaskHoursPerWeek(81), undefined)
  assert.equal(parseTaskHoursPerWeek(-1), undefined)
  assert.equal(parseTaskHoursPerWeek(null), undefined)
  assert.equal(parseTaskHoursPerWeek(""), undefined)
})
