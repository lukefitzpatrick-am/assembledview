/**
 * Codex links (roadmap phase 1): what a caller may send. Shape only; the
 * store checks the target exists. Phase 2 kinds are refused here.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { LINK_LABEL_MAX, parseLinkInput, parseLinkRef, parseLinkTarget, parseLinkUrl } from "../links.js"

test("accepts each phase 1 kind with a valid ref", () => {
  for (const [kind, ref, want] of [
    ["client", "12", "12"],
    ["client", 12, "12"],
    ["mba", " PENFOLD020 ", "PENFOLD020"],
    ["mba", "Historical OX and Harty Clients001", "Historical OX and Harty Clients001"],
    ["line", "golf025-DD-3", "golf025-DD-3"],
    ["billing", "9001", "9001"],
    ["meeting", "341", "341"],
    ["task", "7", "7"],
    ["url", "https://assembledmedia.sharepoint.com/sites/cli-golf/Shared%20Documents/IO.pdf", "https://assembledmedia.sharepoint.com/sites/cli-golf/Shared%20Documents/IO.pdf"],
  ] as const) {
    const r = parseLinkInput({ kind, ref })
    assert.ok(r.ok, `${kind} ${ref}`)
    assert.equal(r.value.ref, want)
    assert.equal(r.value.label, null)
  }
})

test("refuses bad refs", () => {
  assert.equal(parseLinkRef("client", "0"), null)
  assert.equal(parseLinkRef("client", "-3"), null)
  assert.equal(parseLinkRef("client", "1.5"), null)
  assert.equal(parseLinkRef("task", "99999999999999999"), null)
  assert.equal(parseLinkRef("mba", "<b>x</b>"), null)
  assert.equal(parseLinkRef("mba", "a".repeat(41)), null)
  assert.equal(parseLinkRef("line", "a b"), null)
  assert.equal(parseLinkRef("line", "a/b"), null)
  assert.equal(parseLinkRef("client", ""), null)
  assert.equal(parseLinkRef("client", null), null)
})

test("URLs are http(s) only, with no user or password, and capped", () => {
  assert.equal(parseLinkUrl("javascript:alert(1)"), null)
  assert.equal(parseLinkUrl("ftp://x.com/a"), null)
  assert.equal(parseLinkUrl("https://user:pw@x.com/"), null)
  assert.equal(parseLinkUrl("not a url"), null)
  assert.equal(parseLinkUrl(`https://x.com/${"a".repeat(2000)}`), null)
  assert.equal(parseLinkUrl("https://x.com"), "https://x.com/")
})

test("refuses phase 2 kinds while codex_m365 is off, and unknown kinds", () => {
  for (const kind of ["m365_mail", "m365_message", "m365_file", "invoice", "", null]) {
    const r = parseLinkInput({ kind, ref: "1" })
    assert.equal(r.ok, false)
    if (!r.ok) assert.equal(r.error, "invalid_kind")
  }
})

test("labels are one line, capped and without angle brackets", () => {
  const ok = parseLinkInput({ kind: "url", ref: "https://x.com", label: "  IO   signed \n v2 " })
  assert.ok(ok.ok)
  assert.equal(ok.value.label, "IO signed v2")
  for (const label of ["<script>", "a".repeat(LINK_LABEL_MAX + 1), 5]) {
    const r = parseLinkInput({ kind: "url", ref: "https://x.com", label })
    assert.equal(r.ok, false)
  }
})

test("author fields in the body are ignored", () => {
  const r = parseLinkInput({ kind: "client", ref: "3", created_by_email: "someone@else.com", owner_email: "x@y.z" })
  assert.ok(r.ok)
  assert.deepEqual(Object.keys(r.value).sort(), ["kind", "label", "ref"])
})

test("non-object bodies are refused", () => {
  for (const body of [null, "x", [], 3]) assert.equal(parseLinkInput(body).ok, false)
})

test("backlink targets never take a URL", () => {
  assert.equal(parseLinkTarget("url", "https://x.com"), null)
  assert.deepEqual(parseLinkTarget("mba", "golf025"), { kind: "mba", ref: "golf025" })
  assert.equal(parseLinkTarget("mba", ""), null)
})

test("with codex_m365 on, m365 kinds pass with their raw ref; owner and author fields are ignored", () => {
  const r = parseLinkInput({ kind: "m365_file", ref: "  https://x.sharepoint.com/sites/cli-a/f.pdf ", label: "IO", owner_email: "someone@x", created_by_email: "x" }, { m365: true })
  assert.deepEqual(r, { ok: true, value: { kind: "m365_file", ref: "https://x.sharepoint.com/sites/cli-a/f.pdf", label: "IO" } })
  assert.equal(parseLinkInput({ kind: "m365_mail", ref: "" }, { m365: true }).ok, false)
  assert.equal(parseLinkInput({ kind: "m365_mail", ref: "x".repeat(2001) }, { m365: true }).ok, false)
  const label = parseLinkInput({ kind: "m365_message", ref: "https://teams.microsoft.com/l/message/a/1", label: "<b>" }, { m365: true })
  assert.equal(!label.ok && label.error, "invalid_label")
})
