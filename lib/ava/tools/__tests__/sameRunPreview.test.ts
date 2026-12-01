/** Security L10 and M3: the schedule apply waits for the next message; a brain read taints. */
import assert from "node:assert/strict"
import test from "node:test"

import { acceptIngestProposalTool } from "../acceptIngestProposal.js"
import { loadIngestIntoFormTool } from "../loadIngestIntoForm.js"
import { markPreviewed } from "../sameRunPreview.js"
import { taintsConversation } from "../toolAccess.js"
import type { AvaToolContext } from "../types.js"

const ctx = (): AvaToolContext =>
  ({ roles: ["admin"], pendingIngest: { stageId: "s1" }, userEmail: "a@b.com" }) as unknown as AvaToolContext

test("L10: accept and load are refused in the run that reviewed the schedule", async () => {
  for (const tool of [acceptIngestProposalTool, loadIngestIntoFormTool]) {
    const c = ctx()
    markPreviewed(c, "ingest")
    const r = await tool.execute({ confirm: true, mbaNumber: "abc001" }, c)
    assert.equal(r.isError, true)
    assert.match(r.content, /next message/)
  }
})

test("M3: reading a client's brain taints the chat; saving one is a write", () => {
  assert.equal(taintsConversation("get_client_brain"), true)
  assert.equal(taintsConversation("save_client_brain"), false)
})
