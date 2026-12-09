import assert from "node:assert/strict"
import test from "node:test"
import { clientRetainerForMonth, deriveRetainerBillingRecordsForMonth } from "../deriveRetainerReceivables.js"

const penfolds = { id: 1, clientname_input: "Penfolds", monthlyretainer: 12083, retainer_end_month: "2026-12-01" }

test("R0: retainer bills up to and including the end month, then stops", () => {
  assert.equal(clientRetainerForMonth(penfolds, "2026-11"), 12083)
  assert.equal(clientRetainerForMonth(penfolds, "2026-12"), 12083)
  assert.equal(clientRetainerForMonth(penfolds, "2027-01"), 0)
})

test("R0: no end month bills every month; under one cent is none", () => {
  assert.equal(clientRetainerForMonth({ monthlyretainer: "7500" }, "2030-06"), 7500)
  assert.equal(clientRetainerForMonth({ monthlyretainer: 0.000448102002 }, "2026-12"), 0)
  assert.equal(clientRetainerForMonth(null, "2026-12"), 0)
})

test("R0: live billing drops the client after its end month", () => {
  assert.equal(deriveRetainerBillingRecordsForMonth([penfolds], 2026, 12).length, 1)
  assert.deepEqual(deriveRetainerBillingRecordsForMonth([penfolds], 2027, 1), [])
})
