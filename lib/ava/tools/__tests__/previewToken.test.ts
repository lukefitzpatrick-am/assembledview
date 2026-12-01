/** Security L10 and M3: a schedule apply needs an earlier preview of that stage; a brain read taints. */
import assert from "node:assert/strict"
import test from "node:test"

import { acceptIngestProposalTool } from "../acceptIngestProposal.js"
import { loadIngestIntoFormTool } from "../loadIngestIntoForm.js"
import { issuePreview, previewRefusal, PREVIEW_TTL_MS } from "../previewToken.js"
import { taintsConversation } from "../toolAccess.js"
import type { AvaToolContext } from "../types.js"

process.env.APP_SIGNING_SECRET ??= "x".repeat(40)

const ctx = (extra: Partial<AvaToolContext> = {}): AvaToolContext =>
  ({ roles: ["admin"], userSub: "u1", pendingIngest: { stageId: "s1" }, userEmail: "a@b.com", ...extra }) as unknown as AvaToolContext

test("L10: accept and load refuse without an earlier preview of this stage", async () => {
  const run1 = ctx()
  issuePreview(run1, "ingest", "s1")
  const otherStage = ctx()
  issuePreview(otherStage, "ingest", "s2")
  for (const tool of [acceptIngestProposalTool, loadIngestIntoFormTool]) {
    for (const c of [ctx(), run1, ctx({ previewTokens: { ingest: otherStage.capturedPreviewTokens!.ingest } }), ctx({ previewTokens: { ingest: "pv1.x.y" } })]) {
      const r = await tool.execute({ confirm: true, mbaNumber: "abc001" }, c)
      assert.equal(r.isError, true)
      assert.match(r.content, /next message/)
    }
  }
})

test("L10: a token verifies on the next message for the same person and stage, and expires after an hour", () => {
  const t0 = new Date("2026-12-01T00:00:00Z")
  const run1 = ctx()
  issuePreview(run1, "ingest", "s1", t0)
  const next = ctx({ previewTokens: run1.capturedPreviewTokens })
  assert.equal(previewRefusal(next, "ingest", "s1", t0), null)
  assert.notEqual(previewRefusal(next, "lines", "s1", t0), null)
  assert.notEqual(previewRefusal(ctx({ userSub: "u2", previewTokens: run1.capturedPreviewTokens }), "ingest", "s1", t0), null)
  assert.notEqual(previewRefusal(next, "ingest", "s1", new Date(t0.getTime() + PREVIEW_TTL_MS + 1)), null)
})

test("L10: no user, no token", () => {
  const c = ctx({ userSub: undefined })
  issuePreview(c, "ingest", "s1")
  assert.equal(c.capturedPreviewTokens, undefined)
})

test("M3: reading a client's brain taints the chat; saving one is a write", () => {
  assert.equal(taintsConversation("get_client_brain"), true)
  assert.equal(taintsConversation("save_client_brain"), false)
})
