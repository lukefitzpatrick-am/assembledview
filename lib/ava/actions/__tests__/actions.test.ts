/**
 * AVA actions (R4): a signed proposal for this person only, applied once,
 * through the app's writer, logged; and the proposal tool never reaches a
 * tainted chat, an unknown route, /tasks or a switch-off deployment.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { signProposal, verifyProposal, PROPOSAL_TTL_MS } from "../proposalToken.js"
import { confirmAvaAction, type ConfirmDeps } from "../confirm.js"
import type { CodexTaskProposal } from "../types.js"
import { AVA_TOOL_NAMES } from "../../tools/summaries.js"
import { avaToolDefinitionsForPage, type AvaToolFlags } from "../../tools/pageToolOffer.js"
import { isReadTool } from "../../tools/toolAccess.js"
import { checkTaskFields, pickClient } from "../../tools/proposeCodexTask.js"

const ENV = { APP_SIGNING_SECRET: "x".repeat(40) }
const DATA: CodexTaskProposal = { title: "Send Golf the wrap report", clientId: 7, clientName: "Golf", mbaNumber: "golf01", dueOn: "2026-12-05", assigneeEmail: "sam@x.au" }
const now = new Date("2026-11-30T01:00:00Z")
const sign = () => signProposal({ action: "codex_task_create", sub: "auth0|sam", email: "sam@x.au", ask: "make a task", data: DATA }, ENV, now)!

test("proposal token: verifies for its person, refuses others, tampering and age", () => {
  const token = sign()
  const ok = verifyProposal<CodexTaskProposal>(token, { sub: "auth0|sam" }, ENV, now)
  assert.ok(ok.ok)
  assert.deepEqual(ok.ok && ok.payload.data, DATA)
  assert.equal(ok.ok && ok.hash.length, 64)
  assert.deepEqual(verifyProposal(token, { sub: "auth0|kim" }, ENV, now), { ok: false, reason: "not_yours" })
  assert.deepEqual(verifyProposal(token, { sub: "auth0|sam" }, ENV, new Date(now.getTime() + PROPOSAL_TTL_MS + 1)), { ok: false, reason: "expired" })
  const [p, body, mac] = token.split(".")
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), data: { ...DATA, clientId: 1 } })).toString("base64url")
  assert.deepEqual(verifyProposal(`${p}.${forged}.${mac}`, { sub: "auth0|sam" }, ENV, now), { ok: false, reason: "invalid" })
  assert.equal(signProposal({ action: "codex_task_create", sub: "s", email: "e", ask: null, data: DATA }, {}, now), null)
  assert.deepEqual(verifyProposal(token, { sub: "auth0|sam" }, {}, now), { ok: false, reason: "invalid" })
})

const REQ = new Request("http://localhost/api/ava/actions/confirm", { method: "POST" })

function deps(over: Partial<ConfirmDeps> = {}) {
  const log: Array<[string, unknown]> = []
  const d: ConfirmDeps = {
    switchOn: async () => true,
    verify: (t, who) => verifyProposal<CodexTaskProposal>(t, who, ENV, now),
    claim: async (input) => {
      log.push(["claim", input.confirmedByEmail])
      return 11
    },
    claimedStatus: async () => "applied",
    finish: async (id, r) => {
      log.push(["finish", r.status])
    },
    saveDraft: async () => {
      log.push(["draft", "me"])
      return { ok: true, id: "AAMk1", webLink: "https://outlook.office.com/x" }
    },
    createTask: async (_p, actor) => {
      log.push(["create", actor])
      return { ok: true, id: 99 }
    },
    saveBrain: async (p) => {
      log.push(["brain", p.clientId])
      return { ok: true, clientId: p.clientId }
    },
    ...over,
  }
  return { d, log }
}

test("confirm: creates once through the app writer as the confirmer, and logs it", async () => {
  const { d, log } = deps()
  const out = await confirmAvaAction(sign(), { sub: "auth0|sam", email: "Sam@X.au" }, REQ, d)
  assert.deepEqual(out, { status: 200, body: { ok: true, action: "codex_task_create", href: "/tasks/99" } })
  assert.deepEqual(log, [["claim", "sam@x.au"], ["create", "sam@x.au"], ["finish", "applied"]])
})

test("confirm: switch off, someone else's token, a replay and a refusal write nothing extra", async () => {
  const off = deps({ switchOn: async () => false })
  assert.equal((await confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, off.d)).status, 404)
  assert.deepEqual(off.log, [])

  const other = deps()
  assert.equal((await confirmAvaAction(sign(), { sub: "auth0|kim", email: "k" }, REQ, other.d)).status, 403)
  assert.deepEqual(other.log, [])

  const replay = deps({ claim: async () => null })
  const again = await confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, replay.d)
  assert.equal(again.status, 409)
  assert.equal(again.body.ok === false && again.body.error, "already_done")
  assert.deepEqual(replay.log, [])

  // A retry after a refusal or failure must not say the task exists.
  const retry = deps({ claim: async () => null, claimedStatus: async () => "refused" })
  const r2 = await confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, retry.d)
  assert.equal(r2.body.ok === false && r2.body.error, "not_applied")
  assert.deepEqual(retry.log, [])

  const refused = deps({ createTask: async () => ({ ok: false, error: "That client no longer exists." }) })
  const r = await confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, refused.d)
  assert.equal(r.status, 422)
  assert.deepEqual(refused.log.at(-1), ["finish", "refused"])

  const boom = deps({ createTask: async () => { throw new Error("db down") } })
  await assert.rejects(confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, boom.d))
  assert.deepEqual(boom.log.at(-1), ["finish", "failed"])
})

const REGISTRY = AVA_TOOL_NAMES.map((name) => ({ name }))
const offered = (flags: AvaToolFlags, pathname: string | undefined, scope = {}) =>
  avaToolDefinitionsForPage(REGISTRY, pathname ? ({ route: { pathname } } as never) : undefined, flags, scope).map((t): string => t.name)
const ON: AvaToolFlags = { billingRevisions: false, trueUp: false, taskProposals: true }

test("propose_codex_task: a write tag, only with the switch, never tainted, unknown route or /tasks", () => {
  assert.equal(isReadTool("propose_codex_task"), false)
  assert.ok(offered(ON, "/pacing").includes("propose_codex_task"))
  assert.ok(!offered({ ...ON, taskProposals: false }, "/pacing").includes("propose_codex_task"))
  assert.ok(!offered(ON, "/pacing", { tainted: true }).includes("propose_codex_task"))
  assert.ok(!offered(ON, "/pacing", { routeUnknown: true }).includes("propose_codex_task"))
  assert.ok(!offered(ON, "/tasks").includes("propose_codex_task"))
})

test("checkTaskFields and pickClient", () => {
  assert.deepEqual(checkTaskFields({ title: " Call Golf ", dueOn: "2026-12-01" }, "2026-11-30"), { ok: true, title: "Call Golf", dueOn: "2026-12-01", assignee: null })
  assert.equal(checkTaskFields({ title: "" }, "2026-11-30").ok, false)
  assert.equal(checkTaskFields({ title: "x", dueOn: "2026-11-01" }, "2026-11-30").ok, false)
  assert.equal(checkTaskFields({ title: "x", dueOn: "1 Dec" }, "2026-11-30").ok, false)
  assert.equal(checkTaskFields({ title: "x", assigneeEmail: "sam" }, "2026-11-30").ok, false)
  const clients = [{ id: 7, mp_client_name: "Golf Co" }, { id: 8, mp_client_name: "Tea Ltd" }]
  assert.equal(pickClient(clients, "tea ltd", null)?.id, 8)
  assert.equal(pickClient(clients, "golf-co", null)?.id, 7)
  assert.equal(pickClient(clients, "anything", 8)?.id, 8)
  assert.equal(pickClient(clients, undefined, null), null)
})

test("confirm: a failed log write after the create still reports the task", async () => {
  const { d, log } = deps({ finish: async () => { throw new Error("log down") } })
  const out = await confirmAvaAction(sign(), { sub: "auth0|sam", email: "s" }, REQ, d)
  assert.equal(out.status, 200)
  assert.deepEqual(log.map(([k]) => k), ["claim", "create"])
})

test("proposal token: a long ask is cut so the token still verifies", () => {
  const ask = "\u0001\n".repeat(4000)
  const token = signProposal({ action: "codex_task_create", sub: "auth0|sam", email: "s", ask, data: DATA }, ENV, now)!
  const v = verifyProposal<CodexTaskProposal>(token, { sub: "auth0|sam" }, ENV, now)
  assert.equal(v.ok, true)
  assert.equal(v.ok && v.payload.ask?.length, 1000)
})

test("Q82: a brain save confirms with no switch, writes once and is logged", async () => {
  const data = { clientId: 7, clientName: "Acme", brain: "# Tone\nPlain.", links: {}, overwriteLinks: false }
  const token = signProposal({ action: "client_brain_save", sub: "auth0|sam", email: "sam@x.au", ask: "save it", data }, ENV, now)!
  const { d, log } = deps({ switchOn: async (a) => a === "client_brain_save" })
  const out = await confirmAvaAction(token, { sub: "auth0|sam", email: "sam@x.au" }, REQ, d)
  assert.deepEqual(out, { status: 200, body: { ok: true, action: "client_brain_save", href: null } })
  assert.deepEqual(log, [["claim", "sam@x.au"], ["brain", 7], ["finish", "applied"]])
})
