/**
 * Codex phase 2 (P2-1, P2-2): the Microsoft 365 token service and the
 * connect, callback, status and disconnect routes. Pins that the token
 * function takes the request and scopes, never an email; that the session
 * alone decides whose token and row are used; that a Microsoft account that
 * isn't the session's person stores nothing; that no route answer or log
 * line carries a token; and that Disconnect deletes the row. Microsoft is a
 * fake transport and the store is in memory.
 *
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import type { getGraphAccessToken as GetToken } from "../m365Token"
import type { GraphTransportRequest } from "../../m365/graphTransport"
import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()
process.env.APP_SIGNING_SECRET = "k".repeat(48)
process.env.M365_TENANT_ID = "tenant-1"
process.env.CODEX_M365_CLIENT_ID = "client-1"
process.env.CODEX_M365_CLIENT_SECRET = "client-secret-1"

// Compile-time pin: (request, scopes) and nothing else.
type Params = Parameters<typeof GetToken>
const exactParams: [Params] extends [[Request, readonly string[]]] ? ([[Request, readonly string[]]] extends [Params] ? true : false) : false = true
void exactParams

type Session = { user: { email?: string; roles?: string[] } } | null
type Row = {
  ownerEmail: string
  tenantId: string
  msUserId: string
  msAccount: string
  sealed: { ciphertext: string; iv: string; keyVersion: number }
  scopes: string[]
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
}
const state: {
  session: Session
  on: Set<string>
  rows: Map<string, Row>
  aliases: Map<string, string[]>
  me: { id: string; mail: string | null; userPrincipalName: string | null }
  tokenStatus: number
  seen: GraphTransportRequest[]
  logs: string[]
} = { session: null, on: new Set(), rows: new Map(), aliases: new Map(), me: { id: "", mail: null, userPrincipalName: null }, tokenStatus: 200, seen: [], logs: [] }

function reset() {
  state.session = { user: { email: "Luke@AM.example", roles: ["admin"] } }
  state.on = new Set(["codex_v2", "codex_links", "codex_m365"])
  state.rows = new Map()
  state.aliases = new Map()
  state.me = { id: "oid-luke", mail: "luke@am.example", userPrincipalName: "luke@am.example" }
  state.tokenStatus = 200
  state.seen = []
  state.logs = []
}

const fakeTransport = async (req: GraphTransportRequest) => {
  state.seen.push(req)
  if (req.url.includes("/oauth2/v2.0/token")) {
    if (state.tokenStatus !== 200) {
      return { status: state.tokenStatus, headers: {}, bodyText: JSON.stringify({ error: "invalid_grant", error_description: "refresh-SECRET expired" }) }
    }
    const n = state.seen.filter((r) => r.url.includes("/token")).length
    return {
      status: 200,
      headers: {},
      bodyText: JSON.stringify({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, scope: "openid profile offline_access User.Read" }),
    }
  }
  if (req.url.includes("/me/messages")) {
    return { status: 200, headers: {}, bodyText: JSON.stringify({ value: [{ id: "AAkALgAAAAAAHYQDEapmEc2byACqAC", subject: "Signed IO" }] }) }
  }
  if (req.url.includes("/me")) return { status: 200, headers: {}, bodyText: JSON.stringify(state.me) }
  return { status: 404, headers: {}, bodyText: "{}" }
}

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/lib/auth0", { namedExports: { auth0: { getSession: async () => state.session } } })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/features/server", { namedExports: { isFeatureOn: async (key: string) => state.on.has(key) } })
  await mock.module!("@/db", { namedExports: { db: {}, schema: {} } })
  await mock.module!("@/lib/m365/graphTransport", { namedExports: { createFetchGraphTransport: () => fakeTransport } })
  await mock.module!("@/lib/codex/m365Repo", {
    namedExports: {
      readM365Connection: async (email: string) => state.rows.get(email) ?? null,
      saveM365Connection: async (input: Omit<Row, "createdAt" | "updatedAt" | "lastUsedAt">) => {
        state.rows.set(input.ownerEmail, { ...input, createdAt: "2026-11-30T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z", lastUsedAt: null })
      },
      touchM365Connection: async (email: string, update: { sealed: Row["sealed"] | null; scopes: string[] | null }) => {
        const row = state.rows.get(email)
        if (!row) return
        if (update.sealed) row.sealed = update.sealed
        if (update.scopes) row.scopes = update.scopes
        row.lastUsedAt = "now"
      },
      deleteM365Connection: async (email: string) => state.rows.delete(email),
      readOwnAliases: async (email: string) => state.aliases.get(email) ?? [],
    },
  })
}

async function mods() {
  const token = await import("../m365Token.js")
  const crypto = await import("../../m365/tokenCrypto.js")
  const connect = await import("../../../app/api/codex/m365/connect/route.js")
  const callback = await import("../../../app/api/codex/m365/callback/route.js")
  const status = await import("../../../app/api/codex/m365/status/route.js")
  const disconnect = await import("../../../app/api/codex/m365/disconnect/route.js")
  const mail = await import("../../../app/api/codex/m365/mail/route.js")
  return { token, crypto, connect, callback, status, disconnect, mail }
}

async function seedRow(email: string, refresh: string, scopes = ["openid", "profile", "offline_access", "User.Read"]) {
  const { crypto } = await mods()
  state.rows.set(email, {
    ownerEmail: email,
    tenantId: "tenant-1",
    msUserId: `oid-${email}`,
    msAccount: email,
    sealed: await crypto.sealToken(refresh, email),
    scopes,
    createdAt: "c",
    updatedAt: "u",
    lastUsedAt: null,
  })
}

const req = (url: string, init?: RequestInit) => new Request(url, init)

test("getGraphAccessToken takes (request, scopes) only: no email argument", { skip }, async () => {
  const { token } = await mods()
  assert.equal(token.getGraphAccessToken.length, 2)
  assert.doesNotMatch(String(token.getGraphAccessToken).split(")")[0], /email/i)
})

test("the session decides whose token: another person's row is never used", { skip }, async () => {
  reset()
  await seedRow("someone@am.example", "their-refresh")
  const { token } = await mods()
  const r = await token.getGraphAccessToken(req("http://x/"), ["User.Read"])
  assert.deepEqual(r, { ok: false, reason: "not_connected" })
  assert.equal(state.seen.length, 0, "no Microsoft call for someone else's row")
  state.session = null
  assert.deepEqual(await token.getGraphAccessToken(req("http://x/"), ["User.Read"]), { ok: false, reason: "not_signed_in" })
})

test("refresh, rotate and cache: one token call until it nears expiry", { skip }, async () => {
  reset()
  await seedRow("luke@am.example", "refresh-0")
  const { token, crypto } = await mods()
  token.forgetGraphAccessTokens("luke@am.example")
  const a = await token.getGraphAccessToken(req("http://x/"), ["User.Read"])
  assert.equal(a.ok && a.accessToken, "access-1")
  const form = new URLSearchParams(state.seen[0].body ?? "")
  assert.equal(form.get("refresh_token"), "refresh-0")
  const row = state.rows.get("luke@am.example")!
  assert.equal(await crypto.openToken(row.sealed, "luke@am.example"), "refresh-1", "rotated token sealed and stored")
  const b = await token.getGraphAccessToken(req("http://x/"), ["user.read"])
  assert.equal(b.ok && b.accessToken, "access-1")
  assert.equal(state.seen.length, 1, "served from memory")
  state.rows.delete("luke@am.example")
  assert.deepEqual(await token.getGraphAccessToken(req("http://x/"), ["User.Read"]), { ok: false, reason: "not_connected" }, "a deleted row stops a cached token on any instance")
})

test("a scope not granted yet asks for consent; an unopenable or refused token asks to reconnect, logging only the code", { skip }, async () => {
  reset()
  await seedRow("luke@am.example", "r")
  const { token, crypto } = await mods()
  token.forgetGraphAccessTokens("luke@am.example")
  assert.deepEqual(await token.getGraphAccessToken(req("http://x/"), ["Mail.ReadBasic"]), { ok: false, reason: "consent_needed" })

  const row = state.rows.get("luke@am.example")!
  row.sealed = await crypto.sealToken("r", "someone-else@am.example")
  assert.deepEqual(await token.getGraphAccessToken(req("http://x/"), ["User.Read"]), { ok: false, reason: "reconnect" })

  await seedRow("luke@am.example", "r")
  state.tokenStatus = 400
  const warn = mock.method(console, "warn", (...args: unknown[]) => state.logs.push(args.map(String).join(" ")))
  try {
    assert.deepEqual(await token.getGraphAccessToken(req("http://x/"), ["User.Read"]), { ok: false, reason: "reconnect" })
  } finally {
    warn.mock.restore()
  }
  assert.equal(state.logs.length, 1)
  assert.match(state.logs[0], /invalid_grant/)
  assert.doesNotMatch(state.logs[0], /SECRET|refresh-|expired/)
})

test("every route: 404 with codex_v2 or codex_m365 off, 401 without a session, 403 for a client role", { skip }, async () => {
  const { connect, callback, status, disconnect } = await mods()
  const runs = [
    () => connect.GET(req("http://x/api/codex/m365/connect")),
    () => callback.GET(req("http://x/api/codex/m365/callback?code=c&state=s")),
    () => status.GET(req("http://x/api/codex/m365/status")),
    () => disconnect.POST(req("http://x/api/codex/m365/disconnect", { method: "POST" })),
  ]
  for (const run of runs) {
    for (const off of ["codex_v2", "codex_m365"]) {
      reset()
      state.on.delete(off)
      assert.equal((await run()).status, 404, `${off} off`)
    }
    reset()
    state.session = null
    assert.equal((await run()).status, 401)
    reset()
    state.session = { user: { email: "client@brand.example", roles: ["client"] } }
    assert.equal((await run()).status, 403)
    assert.equal(state.seen.length, 0)
  }
})

async function connectThenCallback(query = (s: string) => `code=c0de&state=${s}`) {
  const { connect, callback } = await mods()
  const start = await connect.GET(req("http://av.example/api/codex/m365/connect?feature=mail"))
  assert.equal(start.status, 302)
  const location = new URL(start.headers.get("location")!)
  const setCookie = start.headers.get("set-cookie")!
  assert.match(setCookie, /codex_m365_oauth=/)
  assert.match(setCookie, /HttpOnly/i)
  const cookie = setCookie.split(";")[0]
  const s = location.searchParams.get("state")!
  return {
    location,
    res: await callback.GET(req(`http://av.example/api/codex/m365/callback?${query(s)}`, { headers: { cookie } })),
  }
}

test("connect then callback: same person stored under the session email, with the token sealed", { skip }, async () => {
  reset()
  const { location, res } = await connectThenCallback()
  assert.equal(location.searchParams.get("redirect_uri"), "http://av.example/api/codex/m365/callback")
  assert.match(location.searchParams.get("scope")!, /Mail\.ReadBasic/)
  assert.equal(location.searchParams.get("login_hint"), "luke@am.example")
  assert.equal(res.status, 302)
  assert.equal(new URL(res.headers.get("location")!).search, "?m365=connected")
  const row = state.rows.get("luke@am.example")!
  assert.equal(row.msUserId, "oid-luke")
  assert.ok(!JSON.stringify(row).includes("refresh-1"), "refresh token never stored in clear")
  const tokenForm = new URLSearchParams(state.seen.find((r) => r.url.includes("/token"))!.body ?? "")
  assert.ok(tokenForm.get("code_verifier"))
})

test("a different Microsoft account is refused and nothing is stored; an alias is accepted", { skip }, async () => {
  reset()
  state.me = { id: "oid-x", mail: "brad@am.example", userPrincipalName: "brad@am.example" }
  const refused = await connectThenCallback()
  assert.equal(new URL(refused.res.headers.get("location")!).search, "?m365=wrong_account")
  assert.equal(state.rows.size, 0)

  reset()
  state.me = { id: "oid-l", mail: null, userPrincipalName: "lukef@am.onmicrosoft.com" }
  state.aliases.set("luke@am.example", ["LukeF@am.onmicrosoft.com"])
  const ok = await connectThenCallback()
  assert.equal(new URL(ok.res.headers.get("location")!).search, "?m365=connected")
  assert.equal(state.rows.get("luke@am.example")?.msAccount, "lukef@am.onmicrosoft.com")
})

test("callback refuses a wrong state, a missing cookie and another session's cookie", { skip }, async () => {
  reset()
  const wrong = await connectThenCallback(() => "code=c&state=forged")
  assert.equal(new URL(wrong.res.headers.get("location")!).search, "?m365=expired")
  const { callback } = await mods()
  const none = await callback.GET(req("http://av.example/api/codex/m365/callback?code=c&state=s"))
  assert.equal(new URL(none.headers.get("location")!).search, "?m365=expired")
  assert.equal(state.rows.size, 0)
  assert.equal(state.seen.length, 0, "no code exchange without a valid round trip")

  const { connect } = await mods()
  const start = await connect.GET(req("http://av.example/api/codex/m365/connect"))
  const cookie = start.headers.get("set-cookie")!.split(";")[0]
  const s = new URL(start.headers.get("location")!).searchParams.get("state")!
  state.session = { user: { email: "brad@am.example", roles: ["admin"] } }
  const stolen = await callback.GET(req(`http://av.example/api/codex/m365/callback?code=c&state=${s}`, { headers: { cookie } }))
  assert.equal(new URL(stolen.headers.get("location")!).search, "?m365=expired")
  assert.equal(state.rows.size, 0)
})

test("status shows the account and scopes, never the token; disconnect deletes only the session's row", { skip }, async () => {
  reset()
  await seedRow("luke@am.example", "refresh-luke", ["openid", "User.Read", "Mail.ReadBasic"])
  await seedRow("brad@am.example", "refresh-brad")
  const { status, disconnect } = await mods()
  const body = await (await status.GET(req("http://x/api/codex/m365/status"))).json()
  assert.equal(body.connected, true)
  assert.equal(body.account, "luke@am.example")
  assert.deepEqual(body.features, { mail: true, files: false, search: false })
  const text = JSON.stringify(body)
  assert.ok(!/refresh|ciphertext|iv/i.test(text.replace(/"scopes"/, "")))

  const res = await disconnect.POST(req("http://x/api/codex/m365/disconnect", { method: "POST", body: JSON.stringify({ email: "brad@am.example" }) }))
  assert.equal(res.status, 200)
  assert.equal((await res.json()).consent_url, "https://myapps.microsoft.com")
  assert.equal(state.rows.has("luke@am.example"), false)
  assert.equal(state.rows.has("brad@am.example"), true)
})

test("mail search: gated, asks for mail consent first, then searches with the session person's own token", { skip }, async () => {
  const { mail, token } = await mods()
  reset()
  state.on.delete("codex_m365")
  assert.equal((await mail.GET(req("http://x/api/codex/m365/mail?q=io"))).status, 404)

  reset()
  await seedRow("luke@am.example", "r-luke")
  token.forgetGraphAccessTokens("luke@am.example")
  const consent = await mail.GET(req("http://x/api/codex/m365/mail?q=io"))
  assert.equal(consent.status, 409)
  assert.deepEqual(await consent.json(), { error: "consent_needed", message: "Allow Codex to read this in Microsoft 365 first.", connect_url: "/api/codex/m365/connect?feature=mail" })

  reset()
  await seedRow("luke@am.example", "r-luke", ["openid", "User.Read", "Mail.ReadBasic"])
  await seedRow("brad@am.example", "r-brad", ["openid", "User.Read", "Mail.ReadBasic"])
  token.forgetGraphAccessTokens("luke@am.example")
  const res = await mail.GET(req("http://x/api/codex/m365/mail?q=signed%20io"))
  assert.equal(res.status, 200)
  assert.equal(((await res.json()) as { items: Array<{ subject: string }> }).items[0].subject, "Signed IO")
  assert.equal(new URLSearchParams(state.seen[0].body ?? "").get("refresh_token"), "r-luke")
  assert.equal(state.seen[1].headers?.Authorization, "Bearer access-1")
  assert.equal((await mail.GET(req("http://x/api/codex/m365/mail?q=%20"))).status, 400)
})
