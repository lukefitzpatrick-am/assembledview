import test from "node:test"
import assert from "node:assert/strict"
import { amountInput, dollarsToCentsOrNull, isMonth } from "../input.js"

test("retainer route input: months, dollars to cents, at risk at most the amount", () => {
  assert.equal(isMonth("2026-01"), true)
  assert.equal(isMonth("2026-13"), false)
  assert.equal(dollarsToCentsOrNull("36250"), 3_625_000)
  assert.equal(dollarsToCentsOrNull(-1), null)
  assert.equal(dollarsToCentsOrNull("abc"), null)
  assert.deepEqual(amountInput({ amount: 15100, atRisk: "1510" }), { amountCents: 1_510_000, atRiskCents: 151_000 })
  assert.deepEqual(amountInput({ amount: "7500" }), { amountCents: 750_000, atRiskCents: 0 })
  assert.equal(typeof amountInput({ amount: 0 }), "string")
  assert.equal(typeof amountInput({ amount: 100, atRisk: 101 }), "string")
})
