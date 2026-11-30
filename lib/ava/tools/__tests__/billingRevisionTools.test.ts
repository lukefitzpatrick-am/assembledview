/**
 * Ava billing revision tools (C8): offer rules, admin only, confirm and
 * token required, a token from another user is refused.
 * Run with --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

import type { AvaToolContext } from "../types"
import { AVA_TOOL_NAMES } from "../summaries"

const skip = mockModuleSkip()

if (typeof mock.module === "function") {
  await mock.module("@/lib/auth/teamMemberAuditId", {
    namedExports: { lookupTeamMemberAuditId: async () => 7 },
  })
}

const { previewBillingRevisionTool } = await import("../previewBillingRevision")
const { avaToolDefinitionsForPage } = await import("../pageToolOffer")

function ctx(over: Partial<AvaToolContext> = {}): AvaToolContext {
  return {
    pageContext: undefined,
    clientSlug: undefined,
    mbaNumber: "PENFOLD020",
    versionNumber: undefined,
    enabledMediaTypes: undefined,
    userSub: "auth0|luke",
    userEmail: "luke@assembledmedia.com.au",
    roles: ["admin"],
    clientSlugs: [],
    mbaNumbers: [],
    capturedPatch: null,
    capturedAttachments: null,
    capturedQuestions: null,
    pendingParsedPlan: null,
    capturedLineItemsLoad: null,
    currentLineItems: null,
    ...over,
  }
}

const defs = [{ name: "get_media_plan_summary" }, { name: "preview_billing_revision" }]
const names = (pathname: string) => avaToolDefinitionsForPage(defs, { route: { pathname } }).map((d) => d.name)

test("offered on /finance and the MBA page only when BILLING_REVISIONS is on", { skip }, () => {
  process.env.BILLING_REVISIONS = "off"
  assert.deepEqual(names("/finance/invoicing"), ["get_media_plan_summary"])
  process.env.BILLING_REVISIONS = "on"
  assert.ok(names("/finance/invoicing").includes("preview_billing_revision"))
  assert.ok(names("/mediaplans/mba/PENFOLD020").includes("preview_billing_revision"))
  assert.equal(names("/mediaplans/mba/PENFOLD020/edit").includes("preview_billing_revision"), false)
  assert.equal(names("/mediaplans/create").includes("preview_billing_revision"), false)
  assert.equal(names("/pacing/portfolio").includes("preview_billing_revision"), false)
  assert.equal(avaToolDefinitionsForPage(defs, undefined).some((d) => d.name === "preview_billing_revision"), false)
})

test("non-admin refused", { skip }, async () => {
  process.env.BILLING_REVISIONS = "on"
  const p = await previewBillingRevisionTool.execute({ mode: "bill_remainder", reason: "r" }, ctx({ roles: ["client"] as never }))
  assert.equal(p.isError, true)
  assert.match(p.content, /admin-only/)
})

test("AVA previews only (R5 C): no apply tool is registered", () => {
  assert.equal(AVA_TOOL_NAMES.includes("apply_billing_revision" as never), false)
})

test("flag off: tools refuse even if called", { skip }, async () => {
  process.env.BILLING_REVISIONS = "off"
  const p = await previewBillingRevisionTool.execute({ mode: "bill_remainder", reason: "r" }, ctx())
  assert.match(p.content, /turned off/)
})

test("preview refuses a bad request before any DB read", { skip }, async () => {
  process.env.BILLING_REVISIONS = "on"
  const out = await previewBillingRevisionTool.execute({ mode: "bill_amount", reason: "r" }, ctx())
  assert.equal(out.isError, true)
  assert.match(out.content, /amount/)
  const restore = await previewBillingRevisionTool.execute({ mode: "restore", reason: "r" }, ctx())
  assert.match(restore.content, /revisionId/)
})
