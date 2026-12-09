import assert from "node:assert/strict"
import test from "node:test"
import { scopeMonthYearOptions } from "../scopeListHelpers.js"

test("scopeMonthYearOptions: 24 back, 36 ahead, saved months outside kept and sorted (B10)", () => {
  const now = new Date("2026-12-09T00:00:00Z")
  const opts = scopeMonthYearOptions(now, ["2020-03", "bad", "2026-12"])
  assert.equal(opts[0]!.value, "2020-03")
  assert.equal(opts[0]!.label, "March 2020")
  assert.equal(opts.length, 62)
  assert.equal(opts[1]!.value, "2024-12")
  assert.equal(opts.at(-1)!.value, "2029-12")
})
