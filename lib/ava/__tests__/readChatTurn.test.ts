import assert from "node:assert/strict"
import { test } from "node:test"

import { readChatTurn, toolStepLabel } from "../readChatTurn.js"
import { streamTurn } from "../streamTurn.js"

test("readChatTurn: plain JSON passes through", async () => {
  const res = new Response(JSON.stringify({ error: "no" }), { status: 403, headers: { "content-type": "application/json" } })
  assert.deepEqual(await readChatTurn(res, () => {}), { ok: false, status: 403, data: { error: "no" } })
})

test("readChatTurn: NDJSON reports tools then returns the body", async () => {
  const tools: string[] = []
  const res = streamTurn(new AbortController().signal, async (_s, onTool) => {
    onTool("get_pacing_attention")
    onTool("get_my_data_quality_items")
    return { replyText: "ok" }
  })
  const out = await readChatTurn(res, (n) => tools.push(n))
  assert.deepEqual(tools, ["get_pacing_attention", "get_my_data_quality_items"])
  assert.deepEqual(out, { ok: true, status: 200, data: { replyText: "ok" } })
})

test("readChatTurn: an error line is a failed turn; a cut-off stream throws", async () => {
  const failed = streamTurn(new AbortController().signal, async () => {
    throw new Error("boom")
  })
  assert.deepEqual(await readChatTurn(failed, () => {}), { ok: false, status: 500, data: { error: "boom" } })
  const cut = new Response('{"type":"tool","name":"x"}\n', { headers: { "content-type": "application/x-ndjson" } })
  await assert.rejects(readChatTurn(cut, () => {}), /stopped before it finished/)
})

test("toolStepLabel", () => {
  assert.equal(toolStepLabel("get_pacing_attention"), "Using pacing attention")
  assert.equal(toolStepLabel("apply_form_patch"), "Using apply form patch")
})

test("readChatTurn: live text deltas and resets reach onText", async () => {
  const seen: Array<string | null> = []
  const res = streamTurn(new AbortController().signal, async (_s, _t, onText) => {
    onText("a")
    onText(null)
    onText("b")
    return { replyText: "b" }
  })
  const out = await readChatTurn(res, () => {}, (d) => seen.push(d))
  assert.deepEqual(seen, ["a", null, "b"])
  assert.deepEqual(out.data, { replyText: "b" })
})
