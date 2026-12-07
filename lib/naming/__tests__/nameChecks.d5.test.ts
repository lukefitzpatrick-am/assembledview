import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { checkGeneratedName, nameLimit } from "../nameChecks"

const base = { platform: "meta", level: "ad_set", isPacingGrain: true, planMba: "boss010" }

describe("D5 step 2: workbook name checks", () => {
  it("a house-style name passes", () => {
    assert.deepEqual(checkGeneratedName({ ...base, name: "x-nsw-lal-boss010sm1", lineItemId: "boss010sm1" }), [])
  })
  it("flags an id that is not its own part of the name", () => {
    const w = checkGeneratedName({ ...base, name: "x-nsw-lalboss010sm1", lineItemId: "boss010sm1" })
    assert.match(w[0] ?? "", /not its own part/)
  })
  it("flags an id from another plan, any client code shape", () => {
    const w = checkGeneratedName({ ...base, planMba: "M1TRAF001", name: "x-m1traf002ra1", lineItemId: "m1traf002ra1" })
    assert.deepEqual(w, ["The line id m1traf002ra1 belongs to plan m1traf002, not this plan (m1traf001)."])
  })
  it("only the pacing grain is checked for the id", () => {
    assert.deepEqual(checkGeneratedName({ ...base, isPacingGrain: false, name: "campaign", lineItemId: "boss010sm1" }), [])
  })
  it("flags a name over the limit; CM360 placements allow 512", () => {
    assert.equal(nameLimit("cm360", "placement"), 512)
    assert.equal(nameLimit("meta", "ad_set"), 255)
    const long = `${"a".repeat(300)}-boss010dd1`
    assert.deepEqual(checkGeneratedName({ ...base, platform: "cm360", level: "placement", name: long, lineItemId: "boss010dd1" }), [])
    assert.match(checkGeneratedName({ ...base, name: long, lineItemId: "boss010dd1" })[0] ?? "", /311 characters, over the 255/)
  })
})
