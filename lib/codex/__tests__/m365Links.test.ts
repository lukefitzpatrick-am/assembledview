/**
 * Codex phase 2 (P2-3 to P2-5): checking Microsoft 365 links before they are
 * stored, and opening them. An email must be in the session person's own
 * mailbox (their token, from the request); a client site file resolves on
 * the app-only Sites.Selected token and only on cli-* sites; a personal
 * OneDrive file uses the owner's Files.Read; a Teams link calls nothing.
 * Owner-only items open only for their owner.
 *
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import type { GraphTransportRequest } from "../../m365/graphTransport"
import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()
const MAIL_ID = "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0A3Bz9Ffv7kEacXx5"
const HOST = "assembledmedia.sharepoint.com"

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/lib/codex/m365Token", { namedExports: { getGraphAccessToken: async () => ({ ok: false, reason: "not_connected" }) } })
  await mock.module!("@/lib/partner-ingest/graphToken", { namedExports: { createPartnerGraphToken: () => async () => "app-token" } })
}

type Tok = { ok: true; accessToken: string; ownerEmail: string; account: string } | { ok: false; reason: "not_connected" | "consent_needed" | "reconnect" | "not_signed_in" | "not_configured" }

function deps(opts: { user?: Tok; sites?: string | null; table?: Array<[RegExp, number, unknown]> } = {}) {
  const seen: GraphTransportRequest[] = []
  const userCalls: Array<{ request: Request; scopes: readonly string[] }> = []
  return {
    seen,
    userCalls,
    deps: {
      transport: async (req: GraphTransportRequest) => {
        seen.push(req)
        for (const [re, status, body] of opts.table ?? []) if (re.test(req.url)) return { status, headers: {}, bodyText: JSON.stringify(body) }
        return { status: 404, headers: {}, bodyText: JSON.stringify({ error: { code: "itemNotFound" } }) }
      },
      userToken: async (request: Request, scopes: readonly string[]) => {
        userCalls.push({ request, scopes })
        return opts.user ?? { ok: true as const, accessToken: "user-token", ownerEmail: "luke@am.example", account: "luke@am.example" }
      },
      sitesToken: async () => (opts.sites === undefined ? "app-token" : opts.sites),
      sharepointHost: HOST,
    },
  }
}

const request = new Request("http://x/api/codex/tasks/7/links", { method: "POST" })

test("email: read from the person's own mailbox with their token; label from subject, sender and day", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const d = deps({ table: [[/\/me\/messages\//, 200, { id: MAIL_ID, subject: "Signed IO", from: { emailAddress: { name: "Ana" } }, receivedDateTime: "2026-11-20T01:00:00Z" }]] })
  const r = await prepareM365Link(request, "m365_mail", MAIL_ID, null, d.deps)
  assert.deepEqual(r, { ok: true, kind: "m365_mail", ref: MAIL_ID, label: "Signed IO · Ana · 2026-11-20" })
  assert.equal(d.userCalls[0].request, request, "the token comes from this request's session")
  assert.deepEqual(d.userCalls[0].scopes, ["Mail.ReadBasic"])
  assert.equal(d.seen[0].headers?.Authorization, "Bearer user-token")

  const missing = await prepareM365Link(request, "m365_mail", MAIL_ID, null, deps().deps)
  assert.equal(missing.ok, false)
  assert.equal(!missing.ok && missing.status, 404, "not in their mailbox: not linked")
  const bad = await prepareM365Link(request, "m365_mail", "nope", null, deps().deps)
  assert.equal(!bad.ok && bad.error, "invalid_ref")
})

test("email without consent or connection: 409 with a connect link for mail", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const r = await prepareM365Link(request, "m365_mail", MAIL_ID, null, deps({ user: { ok: false, reason: "consent_needed" } }).deps)
  assert.deepEqual(r, { ok: false, status: 409, error: "consent_needed", message: "Allow Codex to read this in Microsoft 365 first.", connect_url: "/api/codex/m365/connect?feature=mail" })
})

test("client site file: app-only token, cli-* sites only; label is the file name", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const item = { id: "01ITEM", name: "IO <final>.pdf", webUrl: "https://x", parentReference: { driveId: "b!DRIVE" }, sharepointIds: { siteUrl: `https://${HOST}/sites/cli-golf` } }
  const d = deps({ table: [[/\/shares\//, 200, item]] })
  const r = await prepareM365Link(request, "m365_file", `https://${HOST}/sites/cli-golf/Shared%20Documents/IO.pdf`, null, d.deps)
  assert.deepEqual(r, { ok: true, kind: "m365_file", ref: "site:b!DRIVE/01ITEM", label: "IO final.pdf" })
  assert.equal(d.userCalls.length, 0)
  assert.equal(d.seen[0].headers?.Authorization, "Bearer app-token")

  const other = await prepareM365Link(request, "m365_file", `https://${HOST}/sites/Finance/Shared%20Documents/x.pdf`, null, deps().deps)
  assert.equal(!other.ok && other.error, "invalid_ref")
  const offsite = await prepareM365Link(request, "m365_file", "https://dropbox.example/x.pdf", null, deps().deps)
  assert.equal(!offsite.ok && offsite.error, "invalid_ref")
  const root = await prepareM365Link(request, "m365_file", `https://${HOST}/Shared%20Documents/x.docx`, null, deps().deps)
  assert.equal(!root.ok && root.error, "invalid_ref", "a root-site address is not a client site")
  const groupLink = await prepareM365Link(request, "m365_file", `https://${HOST}/:w:/g/Eabc`, null, deps().deps)
  assert.equal(!groupLink.ok && groupLink.error, "invalid_ref")
  const elsewhere = deps({ table: [[/\/shares\//, 200, { ...item, sharepointIds: { siteUrl: `https://${HOST}/sites/Finance` } }]] })
  const moved = await prepareM365Link(request, "m365_file", `https://${HOST}/:b:/s/cli-golf/Eabc`, null, elsewhere.deps)
  assert.equal(!moved.ok && moved.error, "invalid_ref", "the resolved item must itself sit on a cli-* site")
  const malformed = await prepareM365Link(request, "m365_message", "https://teams.microsoft.com/l/message/%E0%A4%A/1", null, deps().deps)
  assert.equal(!malformed.ok && malformed.status, 400, "a broken % sequence is a 400, not a 500")
  const noApp = await prepareM365Link(request, "m365_file", `https://${HOST}/sites/cli-golf/a.pdf`, null, deps({ sites: null }).deps)
  assert.equal(!noApp.ok && noApp.status, 503)
})

test("personal OneDrive file: the owner's Files.Read token; stored as me:", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const d = deps({ table: [[/\/shares\//, 200, { id: "ABC!12", name: "notes.docx", parentReference: { driveId: "ABC" } }]] })
  const r = await prepareM365Link(request, "m365_file", "https://assembledmedia-my.sharepoint.com/:w:/p/luke/Eabc", "My notes", d.deps)
  assert.deepEqual(r, { ok: true, kind: "m365_file", ref: "me:ABC/ABC!12", label: "My notes" })
  assert.deepEqual(d.userCalls[0].scopes, ["Files.Read"])
})

test("Teams message: shape only, no Microsoft call", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const d = deps()
  const r = await prepareM365Link(request, "m365_message", "https://teams.microsoft.com/l/message/19%3Aabc%40thread.tacv2/1732851234567", null, d.deps)
  assert.deepEqual(r, { ok: true, kind: "m365_message", ref: "https://teams.microsoft.com/l/message/19%3Aabc%40thread.tacv2/1732851234567", label: "Teams message" })
  assert.equal(d.seen.length + d.userCalls.length, 0)
})

test("open: email and personal file only for their owner; site file for anyone; Teams is its address", { skip }, async () => {
  const { m365OpenUrl, isOwnerOnly } = await import("../m365Links.js")
  const mail = { to_kind: "m365_mail" as const, to_ref: MAIL_ID, owner_email: "luke@am.example" }
  const other = await m365OpenUrl(request, mail, "brad@am.example", deps().deps)
  assert.equal(!other.ok && other.status, 403)
  const own = await m365OpenUrl(request, mail, "luke@am.example", deps({ table: [[/\/me\/messages\//, 200, { id: MAIL_ID, webLink: "https://outlook.office365.com/owa/?ItemID=1" }]] }).deps)
  assert.deepEqual(own, { ok: true, url: "https://outlook.office365.com/owa/?ItemID=1" })

  const site = { to_kind: "m365_file" as const, to_ref: "site:b!D/01I", owner_email: "luke@am.example" }
  assert.equal(isOwnerOnly(site), false)
  const d = deps({ table: [[/\/drives\/b!D\/items\/01I/, 200, { webUrl: "https://x/renamed.pdf" }]] })
  assert.deepEqual(await m365OpenUrl(request, site, "brad@am.example", d.deps), { ok: true, url: "https://x/renamed.pdf" })
  assert.equal(d.seen[0].headers?.Authorization, "Bearer app-token")

  const personal = { to_kind: "m365_file" as const, to_ref: "me:D/I", owner_email: "luke@am.example" }
  assert.equal(isOwnerOnly(personal), true)
  assert.equal((await m365OpenUrl(request, personal, "brad@am.example", deps().deps)).ok, false)

  const teams = { to_kind: "m365_message" as const, to_ref: "https://teams.microsoft.com/l/message/19%3Aa%40thread.v2/1", owner_email: "luke@am.example" }
  assert.deepEqual(await m365OpenUrl(request, teams, "brad@am.example", deps().deps), { ok: true, url: teams.to_ref })
})

test("a Microsoft refusal while checking answers 502 and logs only its code", { skip }, async () => {
  const { prepareM365Link } = await import("../m365Links.js")
  const logs: string[] = []
  const warn = mock.method(console, "warn", (...a: unknown[]) => logs.push(a.map(String).join(" ")))
  try {
    const r = await prepareM365Link(request, "m365_mail", MAIL_ID, null, deps({ table: [[/messages/, 503, { error: { code: "ServiceUnavailable", message: "private detail" } }]] }).deps)
    assert.equal(!r.ok && r.status, 502)
  } finally {
    warn.mock.restore()
  }
  assert.deepEqual(logs, ["Codex M365 link check refused: ServiceUnavailable"])
})
