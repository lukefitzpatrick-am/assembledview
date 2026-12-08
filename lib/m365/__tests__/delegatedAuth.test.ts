import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"

import {
  authorizeUrl,
  codexM365Config,
  exchangeCode,
  hasScopes,
  M365AuthError,
  matchingAccount,
  mergeScopes,
  newPkce,
  parseGrantedScopes,
  readMe,
  refreshAccessToken,
} from "../delegatedAuth"
import type { GraphTransport, GraphTransportRequest } from "../graphTransport"

const config = { tenantId: "tenant-1", clientId: "client-1", clientSecret: "s3cret" }

function transport(status: number, body: unknown, seen: GraphTransportRequest[] = []): GraphTransport {
  return async (req) => {
    seen.push(req)
    return { status, headers: {}, bodyText: typeof body === "string" ? body : JSON.stringify(body) }
  }
}

test("config needs the tenant and both CODEX_M365 vars, never the app-only M365 client", () => {
  assert.equal(codexM365Config({}), null)
  assert.equal(codexM365Config({ M365_TENANT_ID: "t", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s" }), null)
  assert.deepEqual(codexM365Config({ M365_TENANT_ID: " t ", CODEX_M365_CLIENT_ID: "c", CODEX_M365_CLIENT_SECRET: "s" }), {
    tenantId: "t",
    clientId: "c",
    clientSecret: "s",
  })
})

test("scopes: base first, no duplicates, the Graph prefix dropped, case-insensitive checks", () => {
  assert.deepEqual(mergeScopes(["user.read", "Mail.ReadBasic"], ["mail.readbasic"]), [
    "openid",
    "profile",
    "offline_access",
    "User.Read",
    "Mail.ReadBasic",
  ])
  assert.deepEqual(parseGrantedScopes("https://graph.microsoft.com/Mail.ReadBasic User.Read openid"), ["Mail.ReadBasic", "User.Read", "openid"])
  assert.deepEqual(parseGrantedScopes(undefined), [])
  assert.equal(hasScopes(["mail.readbasic"], ["Mail.ReadBasic"]), true)
  assert.equal(hasScopes(["User.Read"], ["Files.Read"]), false)
})

test("PKCE: S256 challenge of the verifier, fresh each time", async () => {
  const a = await newPkce()
  const b = await newPkce()
  assert.equal(a.challenge, createHash("sha256").update(a.verifier).digest("base64url"))
  assert.ok(a.verifier.length >= 43)
  assert.notEqual(a.verifier, b.verifier)
  assert.notEqual(a.state, b.state)
})

test("authorize URL: tenant endpoint, code flow with S256 and the login hint, no secret", () => {
  const url = new URL(authorizeUrl({ config, redirectUri: "https://av.example/api/codex/m365/callback", scopes: ["openid", "User.Read"], state: "st", challenge: "ch", loginHint: "a@b.c" }))
  assert.equal(url.origin + url.pathname, "https://login.microsoftonline.com/tenant-1/oauth2/v2.0/authorize")
  assert.equal(url.searchParams.get("response_type"), "code")
  assert.equal(url.searchParams.get("code_challenge_method"), "S256")
  assert.equal(url.searchParams.get("code_challenge"), "ch")
  assert.equal(url.searchParams.get("scope"), "openid User.Read")
  assert.equal(url.searchParams.get("login_hint"), "a@b.c")
  assert.ok(!url.toString().includes("s3cret"))
})

test("code exchange posts the verifier and secret as a form and reads the tokens", async () => {
  const seen: GraphTransportRequest[] = []
  const set = await exchangeCode({
    config,
    transport: transport(200, { access_token: "at", refresh_token: "rt", expires_in: 1800, scope: "User.Read Mail.ReadBasic" }, seen),
    code: "c0de",
    verifier: "v",
    redirectUri: "https://av.example/cb",
    scopes: ["User.Read"],
  })
  assert.deepEqual(set, { accessToken: "at", refreshToken: "rt", expiresInSec: 1800, scopes: ["User.Read", "Mail.ReadBasic"] })
  const form = new URLSearchParams(seen[0].body ?? "")
  assert.equal(seen[0].url, "https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token")
  assert.equal(form.get("grant_type"), "authorization_code")
  assert.equal(form.get("code_verifier"), "v")
  assert.equal(form.get("client_secret"), "s3cret")
})

test("a refusal carries only Microsoft's error code, never the body", async () => {
  const body = { error: "invalid_grant", error_description: "AADSTS70000 refresh token rt-SECRET is expired" }
  await assert.rejects(
    refreshAccessToken({ config, transport: transport(400, body), refreshToken: "rt-SECRET", scopes: ["User.Read"] }),
    (e: unknown) => e instanceof M365AuthError && e.code === "invalid_grant" && e.status === 400 && !e.message.includes("SECRET"),
  )
  await assert.rejects(
    refreshAccessToken({ config, transport: transport(500, "<html>"), refreshToken: "x", scopes: [] }),
    (e: unknown) => e instanceof M365AuthError && e.code === "unknown_error",
  )
  await assert.rejects(
    exchangeCode({ config, transport: transport(200, { token_type: "Bearer" }), code: "c", verifier: "v", redirectUri: "r", scopes: [] }),
    (e: unknown) => e instanceof M365AuthError && e.code === "bad_token_response",
  )
})

test("readMe sends the bearer token and reads id, mail and UPN", async () => {
  const seen: GraphTransportRequest[] = []
  const me = await readMe(transport(200, { id: "oid-1", mail: "Luke@AM.example", userPrincipalName: "luke@am.example" }, seen), "at")
  assert.deepEqual(me, { id: "oid-1", mail: "Luke@AM.example", userPrincipalName: "luke@am.example" })
  assert.equal(seen[0].headers?.Authorization, "Bearer at")
  await assert.rejects(readMe(transport(401, { error: { code: "InvalidAuthenticationToken" } }), "at"), (e: unknown) => e instanceof M365AuthError && e.code === "InvalidAuthenticationToken")
})

test("the account must be the session's person: email or a roster alias, by mail or UPN", () => {
  const me = { id: "x", mail: "Luke.F@AM.example", userPrincipalName: "lukef@am.onmicrosoft.com" }
  assert.equal(matchingAccount(me, "luke.f@am.example", []), "luke.f@am.example")
  assert.equal(matchingAccount(me, "luke@other.example", ["LukeF@am.onmicrosoft.com"]), "lukef@am.onmicrosoft.com")
  assert.equal(matchingAccount(me, "someone@am.example", []), null)
  assert.equal(matchingAccount({ id: "x", mail: null, userPrincipalName: null }, "a@b.c", []), null)
})
