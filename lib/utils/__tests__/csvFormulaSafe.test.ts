/** L14: a CSV cell that a spreadsheet would run as a formula is opened as text; numbers stay numbers. */
import assert from "node:assert/strict"
import test from "node:test"

import { csvFormulaSafe } from "../csvFormulaSafe"

test("formula starts get a leading apostrophe", () => {
  for (const s of ["=1+1", "+cmd|' /C calc'!A0", "@SUM(A1)", "-1+2", "\t=x", "\r=x", "=HYPERLINK(\"http://x\")"]) {
    assert.equal(csvFormulaSafe(s), `'${s}`, JSON.stringify(s))
  }
})

test("plain values, numbers and money strings are unchanged", () => {
  for (const s of ["", "Acme", "-1234.56", "-1,234.56", "+5", "-$12.00", "-12%", "1e5", "a=b", "2026-12-01"]) {
    assert.equal(csvFormulaSafe(s), s, JSON.stringify(s))
  }
})
