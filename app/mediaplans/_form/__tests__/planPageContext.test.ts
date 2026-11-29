import assert from "node:assert/strict"
import test from "node:test"

import { buildPlanPageContext, PLAN_CHANNEL_FETCH_KEY } from "../planPageContext"

const toggles = [
  { name: "mp_fixedfee", label: "Fixed Fee" },
  { name: "mp_digidisplay", label: "Digital Display" },
  { name: "mp_radio", label: "Radio" },
]
const values = { mp_digidisplay: true, mp_radio: false, mp_fixedfee: true, mp_campaignname: " Spring " }

test("enabled channels go to AVA as labels and as media container fetch keys", () => {
  const ctx = buildPlanPageContext({ mode: "edit", values, clientName: "Acme", clientSlug: "acme", toggles, pathname: "/x", mbaNumber: "M1", versionNumber: 2 })
  assert.deepEqual(ctx.entities.mediaTypes, ["Digital Display"])
  assert.deepEqual(ctx.entities.enabledMediaTypes, ["digitalDisplay"])
  assert.equal(ctx.entities.versionNumber, 2)
  assert.equal(ctx.route.mbaSlug, "M1")
  assert.equal(ctx.pageText.title, "Edit Spring.")
  assert.ok(!ctx.fields.some((f) => f.id === "mp_fixedfee" || f.id === "mp_client_name"))
})

test("create offers the client pick list and no MBA identity", () => {
  const ctx = buildPlanPageContext({ mode: "create", values: {}, clientName: undefined, clientSlug: undefined, toggles, clientOptions: ["Acme"], pathname: null })
  assert.equal(ctx.fields[0]!.id, "mp_client_name")
  assert.deepEqual(ctx.fields[0]!.options, [{ label: "Acme", value: "Acme" }])
  assert.equal("mbaNumber" in ctx.entities, false)
  assert.equal("mbaSlug" in ctx.route, false)
  assert.equal(ctx.entities.enabledMediaTypes, undefined)
  assert.equal(ctx.route.pathname, "")
  assert.equal(ctx.pageText.title, "Create a campaign.")
})

test("every channel has a fetch key", () => {
  assert.equal(Object.keys(PLAN_CHANNEL_FETCH_KEY).length, 20)
  assert.equal(PLAN_CHANNEL_FETCH_KEY.mp_production, "production")
})
