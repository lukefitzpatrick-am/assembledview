import assert from "node:assert/strict"
import { test } from "node:test"

import { AVA_SERVER_TAINT_RECORD } from "../../taintRules.js"
import { avaToolDefinitionsForPage, type AvaToolFlags } from "../pageToolOffer.js"
import { isCaptureTool, taintsConversation } from "../toolAccess.js"

const DEFS = [{ name: "get_my_suggestions" }, { name: "get_media_plan_summary" }]
const names = (flags: Partial<AvaToolFlags>, route: string, scope = {}) =>
  avaToolDefinitionsForPage(DEFS, { route: { pathname: route } }, { billingRevisions: false, trueUp: false, ...flags }, scope).map((d) => d.name)
const ON = { inboxScan: true, taintRecord: true }

test("get_my_suggestions (Q108): a capture tool that taints, offered on /tasks only", () => {
  assert.equal(isCaptureTool("get_my_suggestions"), true)
  assert.equal(taintsConversation("get_my_suggestions"), true)
  assert.ok(names(ON, "/tasks").includes("get_my_suggestions"))
  for (const route of ["/dashboard", "/mediaplans/create", "/clients"]) assert.equal(names(ON, route).includes("get_my_suggestions"), false, route)
  assert.equal(names(ON, "/tasks", { routeUnknown: true }).includes("get_my_suggestions"), true)
})

test("get_my_suggestions needs My list and the server taint record (Q162, C-195)", () => {
  assert.equal(AVA_SERVER_TAINT_RECORD, true)
  assert.equal(names({ inboxScan: false, taintRecord: true }, "/tasks").includes("get_my_suggestions"), false)
  assert.equal(names({ inboxScan: true, taintRecord: false }, "/tasks").includes("get_my_suggestions"), false)
  assert.equal(names({ inboxScan: true }, "/tasks").includes("get_my_suggestions"), false)
})
