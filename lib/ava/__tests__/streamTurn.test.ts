import assert from "node:assert/strict"
import { test } from "node:test"

import { streamTurn } from "../streamTurn.js"

async function lines(res: Response) {
  return (await res.text()).trim().split("\n").map((l) => JSON.parse(l))
}

test("streamTurn: tool steps, then the body", async () => {
  const res = streamTurn(new AbortController().signal, async (_signal, onToolStart) => {
    onToolStart("get_pacing_attention")
    return { replyText: "ok" }
  })
  assert.match(res.headers.get("content-type") ?? "", /ndjson/)
  assert.deepEqual(await lines(res), [
    { type: "tool", name: "get_pacing_attention" },
    { type: "done", body: { replyText: "ok" } },
  ])
})

test("streamTurn: a failed turn ends with an error line", async () => {
  const res = streamTurn(new AbortController().signal, async () => {
    throw new Error("boom")
  })
  assert.deepEqual(await lines(res), [{ type: "error", error: "boom" }])
})

test("streamTurn: closing the response aborts the turn", async () => {
  let turnSignal: AbortSignal | undefined
  const res = streamTurn(new AbortController().signal, (signal) => {
    turnSignal = signal
    return new Promise(() => {}) // never finishes on its own
  })
  await res.body!.cancel()
  assert.equal(turnSignal?.aborted, true)
})

test("streamTurn: an aborted request aborts the turn", async () => {
  const request = new AbortController()
  let turnSignal: AbortSignal | undefined
  streamTurn(request.signal, (signal) => {
    turnSignal = signal
    return new Promise(() => {})
  })
  await Promise.resolve()
  request.abort()
  assert.equal(turnSignal?.aborted, true)
})

test("streamTurn: text deltas and a reset stream before the body", async () => {
  const res = streamTurn(new AbortController().signal, async (_signal, _onTool, onText) => {
    onText("Let me ")
    onText(null)
    onText("Done.")
    return { replyText: "Done." }
  })
  assert.deepEqual(await lines(res), [
    { type: "text", delta: "Let me " },
    { type: "text_reset" },
    { type: "text", delta: "Done." },
    { type: "done", body: { replyText: "Done." } },
  ])
})
