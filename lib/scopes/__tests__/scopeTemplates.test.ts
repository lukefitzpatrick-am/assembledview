import assert from "node:assert/strict"
import test from "node:test"
import {
  DEFAULT_SCOPE_TEMPLATES,
  parseScopeTemplate,
  SCOPE_TYPES,
  scopeInvoiceName,
} from "../scopeTemplates.js"

test("every type has a built-in draft that survives its own validation", () => {
  for (const { key } of SCOPE_TYPES) {
    const t = DEFAULT_SCOPE_TEMPLATES[key]
    assert.deepEqual(parseScopeTemplate(t), t, key)
  }
})

test("prices: only figures found in real files, the rest are 0 for Luke to set", () => {
  assert.equal(DEFAULT_SCOPE_TEMPLATES.seo.fee_lines[0].cost, 2750)
  assert.equal(DEFAULT_SCOPE_TEMPLATES.organic_social.fee_lines[0].cost, 3000)
  assert.equal(DEFAULT_SCOPE_TEMPLATES.found_or_forgotten.valued_at, 4500)
  assert.equal(DEFAULT_SCOPE_TEMPLATES.pilot_or_passenger.valued_at, 0)
  assert.equal(DEFAULT_SCOPE_TEMPLATES.digital_decode.fee_lines[0].cost, 0)
})

test("admin edits are cleaned: bad bill shape refused, unknown keys dropped, money clamped", () => {
  assert.equal(parseScopeTemplate({ bill_shape: "weekly" }), null)
  const t = parseScopeTemplate({
    bill_shape: "retainer",
    sections: { deliverables: "x", hacked: "y" },
    fee_lines: [{ description: "Fee", cost: "12.345" }, { description: "", cost: -5 }],
    default_months: 999,
  })
  assert.ok(t)
  assert.deepEqual(t!.sections, { deliverables: "x" })
  assert.deepEqual(t!.fee_lines, [{ description: "Fee", cost: 12.35 }])
  assert.equal(t!.default_months, 60)
})

test("invoice name leads with the type, old scopes unchanged", () => {
  assert.equal(scopeInvoiceName({ scope_type: "seo", project_name: "Menu pages" }), "SEO: Menu pages")
  assert.equal(scopeInvoiceName({ scope_type: null, project_name: "Menu pages" }), "Menu pages")
  assert.equal(scopeInvoiceName({ scope_type: "other", project_name: "CDP" }), "CDP")
  assert.equal(scopeInvoiceName({ scope_type: "seo", project_name: "" }), "SEO")
})
