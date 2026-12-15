import assert from "node:assert/strict"
import test from "node:test"

import { parseClientNameAliases } from "../clientNameAliases.js"

test("parse: keeps name aliases (no @ needed), trims, drops blanks, non-strings and case repeats", () => {
  assert.deepEqual(parseClientNameAliases([" Go Golfer ", "go golfer", "", 7, null, "PGA_AU_2026"]), ["Go Golfer", "PGA_AU_2026"])
  assert.deepEqual(parseClientNameAliases("PGA"), [])
  assert.deepEqual(parseClientNameAliases(null), [])
})
