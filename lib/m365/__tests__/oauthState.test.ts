import assert from "node:assert/strict"
import test from "node:test"

import { M365_OAUTH_MAX_AGE_SEC, openOAuthState, sealOAuthState } from "../oauthState"

const env = { APP_SIGNING_SECRET: "z".repeat(48) }
const value = { state: "st-1", verifier: "ver-1", scopes: ["openid", "User.Read"], iat: 1_000_000 }

test("opens for the same session, state and within 10 minutes; hides the verifier", async () => {
  const cookie = await sealOAuthState(value, "Luke@AM.example", env)
  assert.ok(!cookie.includes("ver-1"))
  assert.deepEqual(await openOAuthState(cookie, "luke@am.example", "st-1", value.iat + 1000, env), value)
})

test("refuses another session, another state, an old or future cookie, and junk", async () => {
  const cookie = await sealOAuthState(value, "luke@am.example", env)
  assert.equal(await openOAuthState(cookie, "someone@am.example", "st-1", value.iat, env), null)
  assert.equal(await openOAuthState(cookie, "luke@am.example", "st-2", value.iat, env), null)
  assert.equal(await openOAuthState(cookie, "luke@am.example", null, value.iat, env), null)
  assert.equal(await openOAuthState(cookie, "luke@am.example", "st-1", value.iat + M365_OAUTH_MAX_AGE_SEC * 1000 + 1, env), null)
  assert.equal(await openOAuthState(cookie, "luke@am.example", "st-1", value.iat - 1, env), null)
  assert.equal(await openOAuthState("1.abc.def", "luke@am.example", "st-1", value.iat, env), null)
  assert.equal(await openOAuthState(null, "luke@am.example", "st-1", value.iat, env), null)
})
