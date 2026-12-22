import assert from "node:assert/strict"
import { test } from "node:test"

import { resolveLinePace } from "../lineCardPace.js"

const base = { timePct: 40, linePct: 100, budget: 10_000, start: "2026-12-01", asOf: "2026-12-12", hasFactRows: true }

test("Q944: spend while nothing is expected yet reads Ahead, not On track", () => {
  assert.equal(resolveLinePace({ ...base, spend: 500, expected: 0 }), "ahead")
})

test("Q944: spend against an expected figure still bands as before", () => {
  assert.equal(resolveLinePace({ ...base, spend: 4_000, expected: 4_000 }), "on_track")
})

test("Q944: a line with no target (budget 0) is not called Ahead", () => {
  assert.notEqual(resolveLinePace({ ...base, budget: 0, spend: 500, expected: 0 }), "ahead")
})
