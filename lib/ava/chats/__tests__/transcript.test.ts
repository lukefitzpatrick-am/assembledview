import assert from "node:assert/strict"
import test from "node:test"

import { chatOwner } from "../owner.js"
import { coerceSavedMessages, orderSavedChats, savedChatTitle, savedTranscript, SAVED_CHAT_MAX_MESSAGES } from "../transcript.js"

test("saved transcript: user and assistant text only, the reply added, newest kept", () => {
  const out = savedTranscript(
    [
      { role: "system", content: "x" },
      { role: "user", content: "Add Feb search" },
      { role: "assistant", content: [{ type: "text", text: "Which client?" }, { type: "image", source: {} }] },
      { role: "user", content: "   " },
    ],
    "Done.",
  )
  assert.deepEqual(out, [
    { role: "user", text: "Add Feb search" },
    { role: "assistant", text: "Which client?" },
    { role: "assistant", text: "Done." },
  ])
  const long = Array.from({ length: 250 }, (_, i) => ({ role: "user", content: `m${i}` }))
  const capped = savedTranscript(long, "")
  assert.equal(capped.length, SAVED_CHAT_MAX_MESSAGES)
  assert.equal(capped[capped.length - 1].text, "m249")
})

test("saved chat title: the first question on one line, cut at 80", () => {
  assert.equal(savedChatTitle([{ role: "assistant", text: "Hi" }, { role: "user", text: "need a social\nplan for feb" }]), "need a social plan for feb")
  assert.equal(savedChatTitle([{ role: "user", text: "x".repeat(100) }]).length, 80)
})

test("saved messages read back: junk dropped", () => {
  assert.deepEqual(coerceSavedMessages([{ role: "user", text: "a" }, { role: "tool", text: "b" }, { role: "assistant" }, null]), [{ role: "user", text: "a" }])
  assert.deepEqual(coerceSavedMessages("nope"), [])
})

test("recent chats (Q798): this plan, then this client, then newest", () => {
  const c = (id: string, mbaNumber: string | null, clientName: string | null, updatedAt: string) => ({ id, mbaNumber, clientName, updatedAt })
  const out = orderSavedChats(
    [c("a", null, null, "2026-12-16T05:00"), c("b", "abc01", "Acme", "2026-12-01T00:00"), c("c", null, "acme", "2026-12-02T00:00"), c("d", null, "Other", "2026-12-15T00:00")],
    { mbaNumber: "abc01", clientName: "Acme" },
  )
  assert.deepEqual(out.map((x) => x.id), ["b", "c", "a", "d"])
})

test("chat owner: the sub, else the email", () => {
  assert.equal(chatOwner({ sub: "auth0|1", email: "a@b" }), "auth0|1")
  assert.equal(chatOwner({ email: "a@b" }), "a@b")
  assert.equal(chatOwner(null), "")
})
