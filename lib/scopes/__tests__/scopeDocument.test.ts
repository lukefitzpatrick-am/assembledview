import assert from "node:assert/strict"
import test from "node:test"
import { scopeDocFacts } from "../scopeDocument.js"

test("a retainer's runs, fees and note", () => {
  const f = scopeDocFacts({
    scope_type: "seo",
    bill_shape: "retainer",
    cost: [{ cost: 4500 }, { cost: "7500" }],
    billing_schedule: [
      { month: "March 2027", cost: 4000 },
      { month: "2027-01", cost: 4000 },
      { month: "2027-02", cost: 4000 },
      { month: "2027-04", cost: 0 },
    ],
  })
  assert.equal(f.typeLabel, "SEO")
  assert.equal(f.fees, 12000)
  assert.equal(f.feesNote, "ex GST, monthly retainer")
  assert.equal(f.runs, "January 2027 to March 2027")
  assert.equal(f.runsNote, "3 months billed")
  assert.equal(f.valuedAtText, null)
})

test("complimentary: valued at from cents (saved) or dollars (form), no fees", () => {
  const saved = scopeDocFacts({ bill_shape: "complimentary", valued_at_cents: 450000, cost: [{ cost: 100 }], billing_schedule: [{ month: "2027-01", cost: 100 }] })
  assert.equal(saved.fees, 0)
  assert.match(saved.valuedAtText ?? "", /valued at \$4,500\.00 \+ GST/)
  assert.equal(scopeDocFacts({ bill_shape: "complimentary", valued_at: 4500 }).valuedAtText, saved.valuedAtText)
  assert.equal(saved.runs, null)
  assert.equal(saved.runsNote, null)
})
