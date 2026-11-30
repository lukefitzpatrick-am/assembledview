/**
 * Phase 3 pure rules (`lib/codex/notes.ts`): scopes, titles and bodies, the
 * one-editor lock, new mentions only, templates and decision input.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  activeLockHolder,
  canTakeLock,
  isNoteTemplateKey,
  newlyMentioned,
  NOTE_TEMPLATES,
  parseDecisionInput,
  parseMessageBody,
  parseNoteBody,
  parseNoteTitle,
  parseScope,
} from "../notes"

test("scope: client id or MBA in lower case", () => {
  assert.deepEqual(parseScope("mba", " GOLF025 "), { kind: "mba", ref: "golf025" })
  assert.deepEqual(parseScope("client", "12"), { kind: "client", ref: "12" })
  assert.equal(parseScope("task", "1"), null)
  assert.equal(parseScope("client", "x"), null)
})

test("titles, bodies and messages", () => {
  assert.equal(parseNoteTitle("  Brief \n one "), "Brief one")
  assert.equal(parseNoteTitle(""), null)
  assert.equal(parseNoteTitle("x".repeat(201)), null)
  assert.equal(parseNoteBody("a\r\nb"), "a\nb")
  assert.equal(parseNoteBody(""), "")
  assert.equal(parseNoteBody("x".repeat(100_001)), null)
  assert.equal(parseMessageBody("  "), null)
  assert.equal(parseMessageBody(" hi "), "hi")
})

test("lock: lapsed after its time, the holder may renew, others wait", () => {
  const lock = { email: "a@x.au", until: "2026-12-01T00:02:00Z" }
  const t = Date.parse("2026-12-01T00:01:00Z")
  assert.equal(activeLockHolder(lock, t), "a@x.au")
  assert.equal(activeLockHolder(lock, Date.parse("2026-12-01T00:02:00Z")), null)
  assert.equal(canTakeLock(lock, "a@x.au", t), true)
  assert.equal(canTakeLock(lock, "b@x.au", t), false)
  assert.equal(canTakeLock({ email: null, until: null }, "b@x.au", t), true)
})

test("only people not mentioned before are told", () => {
  assert.deepEqual(newlyMentioned(["a", "b"], ["b", "c", "c"]), ["c"])
})

test("three templates", () => {
  assert.deepEqual(Object.keys(NOTE_TEMPLATES), ["brief", "wrap", "call"])
  assert.equal(isNoteTemplateKey("wrap"), true)
  assert.equal(isNoteTemplateKey("toString"), false)
})

test("decision input: defaults, limits, never the author from the body", () => {
  const ok = parseDecisionInput({ question: " Shift spend? ", options: ["Yes", "No", "Yes"], choice: "Yes", rationale: " CPMs " }, "me@x.au", "2026-11-30")
  assert.deepEqual(ok, {
    ok: true,
    value: { question: "Shift spend?", options: ["Yes", "No"], choice: "Yes", rationale: "CPMs", decided_by_email: "me@x.au", decided_on: "2026-11-30", plan_version_id: null, supersedes_id: null },
  })
  const by = parseDecisionInput({ question: "q", choice: "c", decided_by_email: "Client@Brand.com", decided_on: "2026-11-01", plan_version_id: "501", supersedes_id: 3 }, "me@x.au", "2026-11-30")
  assert.ok(by.ok)
  assert.equal(by.value.decided_by_email, "client@brand.com")
  assert.equal(by.value.plan_version_id, 501)
  assert.equal(by.value.supersedes_id, 3)
  for (const bad of [
    { choice: "c" },
    { question: "q" },
    { question: "q", choice: "c", options: "a" },
    { question: "q", choice: "c", options: Array.from({ length: 11 }, (_, i) => `o${i}`) },
    { question: "q", choice: "c", decided_on: "2026-12-01" },
    { question: "q", choice: "c", decided_on: "30/11/2026" },
    { question: "q", choice: "c", decided_by_email: "nobody" },
    { question: "q", choice: "c", supersedes_id: -1 },
  ]) {
    assert.equal(parseDecisionInput(bad, "me@x.au", "2026-11-30").ok, false, JSON.stringify(bad))
  }
})
