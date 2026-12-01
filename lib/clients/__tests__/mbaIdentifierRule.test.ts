import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { MBA_IDENTIFIER_RULE_MESSAGE, newMbaIdentifierProblem } from "../mbaIdentifierRule"

describe("new client code rule (D3, C-452)", () => {
  const existing = ["penfold", "acme1", "HUMFOR", "m1traf", null, ""]
  const cases: Array<[string, string | null]> = [
    ["boss", null],
    ["penfold", null], // a shared code stays allowed (D4)
    ["mitchwin", null], // 8 letters
    [" golf ", null], // trimmed
    ["ab", MBA_IDENTIFIER_RULE_MESSAGE], // too short
    ["mitchwins", MBA_IDENTIFIER_RULE_MESSAGE], // 9 letters
    ["Boss", MBA_IDENTIFIER_RULE_MESSAGE], // capitals
    ["m1traf", MBA_IDENTIFIER_RULE_MESSAGE], // digits
    ["iwd2026", MBA_IDENTIFIER_RULE_MESSAGE],
    ["test-qa", MBA_IDENTIFIER_RULE_MESSAGE], // punctuation
    ["boss eng", MBA_IDENTIFIER_RULE_MESSAGE], // space
    ["", MBA_IDENTIFIER_RULE_MESSAGE],
  ]
  for (const [raw, want] of cases) {
    it(JSON.stringify(raw), () => assert.equal(newMbaIdentifierProblem(raw, existing), want))
  }

  it("refuses a code when an existing code is it plus digits", () => {
    assert.match(newMbaIdentifierProblem("acme", existing) ?? "", /existing code "acme1"/)
  })
  it("letters after the code are not a clash", () => {
    assert.equal(newMbaIdentifierProblem("pen", existing), null)
  })
})
