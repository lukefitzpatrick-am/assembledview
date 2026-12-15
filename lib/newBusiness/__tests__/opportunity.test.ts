import assert from "node:assert/strict"
import { test } from "node:test"

import { financialYearStart, isOpen, parseOpportunityInput, prospectChannelName, sameNameKey } from "../opportunity"

test("create needs a name; value is dollars in, cents out; bad input is refused", () => {
  assert.deepEqual(parseOpportunityInput({}, "create"), { ok: false, error: "Give the opportunity a name." })
  const ok = parseOpportunityInput({ name: "  Chum   Bucket ", value: "$240,000.50", stage: "rfp", ownerEmail: "Sandy@Assembledmedia.com.au", nda: true }, "create")
  assert.deepEqual(ok, { ok: true, value: { name: "Chum Bucket", valueCents: 24000050, stage: "rfp", ownerEmail: "sandy@assembledmedia.com.au", nda: true } })
  assert.equal(parseOpportunityInput({ name: "x", stage: "qualified" }, "create").ok, false)
  assert.equal(parseOpportunityInput({ name: "x", value: "-5" }, "create").ok, false)
  assert.equal(parseOpportunityInput({ name: "x", nextStepDue: "22/12/2026" }, "create").ok, false)
  assert.equal(parseOpportunityInput({ nda: true }, "update").ok, false, "NDA is set once, at create")
  assert.equal(parseOpportunityInput({ name: "x", clientId: "abc" }, "create").ok, false)
})

test("update only touches what was sent; empty clears", () => {
  assert.deepEqual(parseOpportunityInput({ stage: "won", value: "", nextStep: " " }, "update"), { ok: true, value: { stage: "won", valueCents: null, nextStep: null } })
})

test("open stages, channel names and the financial year", () => {
  assert.equal(isOpen("pitch"), true)
  assert.equal(isOpen("won"), false)
  assert.equal(prospectChannelName("Chum Bucket: Pitch #2 / NDA"), "Chum Bucket Pitch 2 NDA")
  assert.equal(prospectChannelName("x".repeat(80)).length, 50)
  assert.equal(sameNameKey("  Chum   BUCKET "), sameNameKey("chum bucket"))
  assert.equal(financialYearStart("2026-12-14"), "2026-07-01")
  assert.equal(financialYearStart("2027-03-01"), "2026-07-01")
  assert.equal(financialYearStart("2026-07-01"), "2026-07-01")
})
