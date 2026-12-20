import assert from "node:assert/strict"
import { test } from "node:test"

import { percentOf, round2, wholePercent } from "@/lib/money"

test("round2 rounds to two places and passes non-finite values through", () => {
  assert.equal(round2(1.005), 1.01)
  assert.equal(round2(12.3456), 12.35)
  assert.equal(round2(-2.675), -2.68)
  assert.ok(Number.isNaN(round2(Number.NaN)))
  assert.equal(round2(Infinity), Infinity)
})

test("percentOf is to the cent", () => {
  assert.equal(percentOf(1000, 15), 150)
  assert.equal(percentOf(19583.33, 10), 1958.33)
})

test("wholePercent", () => {
  assert.equal(wholePercent(0.456), 46)
  assert.equal(wholePercent(1), 100)
  assert.ok(Number.isNaN(wholePercent(Number.NaN)))
})
