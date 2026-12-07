/**
 * R8: Outlook drafts. A signed proposal, its own switch, saved through the
 * person's own Graph token with Mail.ReadWrite to /me/messages (a draft, never
 * a send), and the proposal tool never reaches a tainted chat or /tasks.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { confirmAvaAction, type ConfirmDeps } from "../confirm.js"
import { graphDraftBody, MAIL_DRAFT_SCOPES, saveOutlookDraft } from "../mailDraft.js"
import { signProposal, verifyProposal } from "../proposalToken.js"
import type { MailDraftProposal } from "../types.js"
import { AVA_TOOL_NAMES } from "../../tools/summaries.js"
import { avaToolDefinitionsForPage, type AvaToolFlags } from "../../tools/pageToolOffer.js"
import { isReadTool } from "../../tools/toolAccess.js"
import { checkMailDraft } from "../../tools/proposeMailDraft.js"

const ENV = { APP_SIGNING_SECRET: "x".repeat(40) }
const now = new Date("2026-11-30T01:00:00Z")
const DRAFT: MailDraftProposal = { to: ["kim@client.com.au"], cc: [], subject: "Wrap report", body: "Hi Kim,\n\nAttached soon.\n\nSam" }
const REQ = new Request("http://localhost/api/ava/actions/confirm", { method: "POST" })

test("checkMailDraft: real addresses, a recipient, a subject and a body", () => {
  assert.deepEqual(checkMailDraft({ to: [" Kim@Client.com.au "], subject: "Hi", body: "Body" }), {
    ok: true,
    draft: { to: ["kim@client.com.au"], cc: [], subject: "Hi", body: "Body" },
  })
  assert.equal(checkMailDraft({ to: [], subject: "Hi", body: "B" }).ok, false)
  assert.equal(checkMailDraft({ to: ["kim"], subject: "Hi", body: "B" }).ok, false)
  assert.equal(checkMailDraft({ to: ["a@b.co, c@d.co"], subject: "Hi", body: "B" }).ok, false)
  assert.equal(checkMailDraft({ to: ["a@b.co"], subject: "", body: "B" }).ok, false)
  assert.equal(checkMailDraft({ to: "a@b.co", subject: "Hi", body: "B" }).ok, false)
})

test("propose_mail_draft: a write tag, only with its switch, never tainted, unknown route or /tasks", () => {
  const reg = AVA_TOOL_NAMES.map((name) => ({ name }))
  const ON: AvaToolFlags = { billingRevisions: false, trueUp: false, mailDrafts: true }
  const offered = (flags: AvaToolFlags, pathname: string, scope = {}) =>
    avaToolDefinitionsForPage(reg, { route: { pathname } } as never, flags, scope).map((t): string => t.name)
  assert.equal(isReadTool("propose_mail_draft"), false)
  assert.ok(offered(ON, "/pacing").includes("propose_mail_draft"))
  assert.ok(!offered({ ...ON, mailDrafts: false }, "/pacing").includes("propose_mail_draft"))
  assert.ok(!offered(ON, "/pacing", { tainted: true }).includes("propose_mail_draft"))
  assert.ok(!offered(ON, "/pacing", { routeUnknown: true }).includes("propose_mail_draft"))
  assert.ok(!offered(ON, "/tasks").includes("propose_mail_draft"))
})

test("saveOutlookDraft: the person's token with Mail.ReadWrite, POST /me/messages, never a send", async () => {
  const seen: Array<{ scopes: readonly string[]; url?: string; method?: string; body?: string | null }> = []
  const out = await saveOutlookDraft(DRAFT, REQ, {
    token: async (_r, scopes) => {
      seen.push({ scopes })
      return { ok: true, accessToken: "tok", ownerEmail: "sam@x.au", account: "sam@x.au" }
    },
    transport: async (req) => {
      seen.push({ scopes: [], url: req.url, method: req.method, body: req.body })
      return { status: 201, headers: {}, bodyText: JSON.stringify({ id: "AAMk1", webLink: "https://outlook.office.com/owa/?ItemID=1" }) }
    },
  })
  assert.deepEqual(out, { ok: true, id: "AAMk1", webLink: "https://outlook.office.com/owa/?ItemID=1" })
  assert.deepEqual(seen[0]?.scopes, MAIL_DRAFT_SCOPES)
  assert.deepEqual(MAIL_DRAFT_SCOPES, ["Mail.ReadWrite"])
  assert.equal(seen[1]?.method, "POST")
  assert.equal(seen[1]?.url, "https://graph.microsoft.com/v1.0/me/messages")
  assert.doesNotMatch(String(seen[1]?.url), /send/i)
  assert.deepEqual(JSON.parse(String(seen[1]?.body)), graphDraftBody(DRAFT))

  const noConsent = await saveOutlookDraft(DRAFT, REQ, { token: async () => ({ ok: false, reason: "consent_needed" }) })
  assert.equal(noConsent.ok, false)
  const refused = await saveOutlookDraft(DRAFT, REQ, {
    token: async () => ({ ok: true, accessToken: "t", ownerEmail: "s", account: "s" }),
    transport: async () => ({ status: 403, headers: {}, bodyText: "" }),
  })
  assert.equal(refused.ok, false)
})

test("confirm: a mail draft needs its own switch and saves once, logged with the Outlook id", async () => {
  const token = signProposal({ action: "m365_mail_draft", sub: "auth0|sam", email: "sam@x.au", ask: "email Kim", data: DRAFT }, ENV, now)!
  const log: string[] = []
  const deps = (mailOn: boolean): ConfirmDeps => ({
    switchOn: async (action) => (action === "m365_mail_draft" ? mailOn : true),
    verify: (t, who) => verifyProposal(t, who, ENV, now),
    claim: async () => 5,
    claimedStatus: async () => null,
    finish: async (_id, r) => {
      log.push(`finish:${r.status}:${r.status === "applied" ? r.resultRef : ""}`)
    },
    createTask: async () => {
      throw new Error("not a task")
    },
    saveBrain: async () => {
      throw new Error("not a brain")
    },
    saveDraft: async () => {
      log.push("draft")
      return { ok: true, id: "AAMk1", webLink: "https://outlook.office.com/x" }
    },
  })
  assert.equal((await confirmAvaAction(token, { sub: "auth0|sam", email: "s" }, REQ, deps(false))).status, 404)
  assert.deepEqual(log, [])
  const out = await confirmAvaAction(token, { sub: "auth0|sam", email: "s" }, REQ, deps(true))
  assert.deepEqual(out, { status: 200, body: { ok: true, action: "m365_mail_draft", href: "https://outlook.office.com/x" } })
  assert.deepEqual(log, ["draft", "finish:applied:outlook:AAMk1"])
})
