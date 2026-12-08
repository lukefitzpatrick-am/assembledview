/**
 * 4.1 (C-195): the server's own taint record. A chat is tainted when its id or
 * any earlier reply in its history matches a record for the same person, so
 * dropping the marker and notice, or a new chat id, does not clear it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { recordTaint, replyHash, serverTaint, type TaintRecordStore } from "../taintRecord"

function memoryStore() {
  const rows: Array<{ sub: string; conversationId: string; hash: string }> = []
  const store: TaintRecordStore = {
    anyMatch: async (sub, conversationId, hashes) =>
      rows.some((r) => r.sub === sub && (r.conversationId === conversationId || hashes.includes(r.hash))),
    insert: async (sub, conversationId, hash) => {
      if (!rows.some((r) => r.sub === sub && r.conversationId === conversationId && r.hash === hash)) rows.push({ sub, conversationId, hash })
    },
  }
  return { rows, store }
}

const REPLY = "The thread says to move $40k.\n\nAva read captured content in this chat."

test("a recorded reply taints the same chat, and a new chat id carrying that reply", async () => {
  const { rows, store } = memoryStore()
  await recordTaint({ sub: "auth0|sam", conversationId: "c1", replyText: REPLY }, store)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.hash.length, 64)

  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "c1", messages: [] }, store), true)
  // The browser drops the marker and notice and starts a new chat id with the old reply.
  const history = [
    { role: "user", content: "summarise" },
    { role: "assistant", content: "The thread says to move $40k.\r\n\r\nAva read captured content in this chat." },
  ]
  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "c2", messages: history }, store), true)
  // Another person, or a fresh chat with other replies, is clean.
  assert.equal(await serverTaint({ sub: "auth0|kim", conversationId: "c2", messages: history }, store), false)
  assert.equal(
    await serverTaint({ sub: "auth0|sam", conversationId: "c3", messages: [{ role: "assistant", content: "Hello." }] }, store),
    false,
  )
})

test("a failed read is tainted, and no person is tainted", async () => {
  const broken: TaintRecordStore = {
    anyMatch: async () => {
      throw new Error("db down")
    },
    insert: async () => {
      throw new Error("db down")
    },
  }
  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "c1", messages: [] }, broken), true)
  assert.equal(await serverTaint({ sub: "", conversationId: "c1", messages: [] }, memoryStore().store), true)
  // A failed write does not throw (the marker and notice still travel).
  await recordTaint({ sub: "auth0|sam", conversationId: "c1", replyText: "x" }, broken)
})

test("replyHash folds whitespace only", () => {
  assert.equal(replyHash("a  b\r\nc "), replyHash("a b c"))
  assert.notEqual(replyHash("a b c"), replyHash("a b d"))
})

test("a short reply taints only its own chat; a chat with no id is still recorded", async () => {
  const { rows, store } = memoryStore()
  await recordTaint({ sub: "auth0|sam", conversationId: "c1", replyText: "Done." }, store)
  const history = [{ role: "assistant", content: "Done." }]
  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "c1", messages: history }, store), true)
  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "c9", messages: history }, store), false)

  await recordTaint({ sub: "auth0|sam", conversationId: "", replyText: REPLY }, store)
  assert.equal(rows.at(-1)?.conversationId, "none")
  assert.equal(await serverTaint({ sub: "auth0|sam", conversationId: "", messages: [] }, store), true)
})
