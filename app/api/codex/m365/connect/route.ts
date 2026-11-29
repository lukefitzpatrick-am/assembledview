import { NextResponse } from "next/server"
import { readM365Connection } from "@/lib/codex/m365Repo"
import { authorizeUrl, codexM365Config, isM365Feature, M365_FEATURE_SCOPES, mergeScopes, newPkce } from "@/lib/m365/delegatedAuth"
import { M365_OAUTH_COOKIE, M365_OAUTH_MAX_AGE_SEC, sealOAuthState } from "@/lib/m365/oauthState"
import { jsonError } from "../../_shared"
import { m365Gate, m365RedirectUri } from "../_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/m365/connect[?feature=mail|files] (phase 2, switch
 * codex_m365): starts Microsoft sign-in for the session's person. Asks for
 * the base scopes, the ones already granted and the feature's scope
 * (incremental consent). The state and PKCE verifier go in a sealed
 * httpOnly cookie bound to the session email.
 */
export async function GET(request: Request) {
  const gate = await m365Gate(request)
  if ("error" in gate) return gate.error
  const config = codexM365Config()
  if (!config) return jsonError(503, "not_configured", "Microsoft 365 isn't set up for this app yet.")
  const feature = new URL(request.url).searchParams.get("feature")
  if (feature != null && !isM365Feature(feature)) return jsonError(400, "invalid_feature", "Ask for mail or files.")
  try {
    const existing = await readM365Connection(gate.email)
    const scopes = mergeScopes(existing?.scopes ?? [], feature ? [M365_FEATURE_SCOPES[feature]] : [])
    const pkce = await newPkce()
    const cookie = await sealOAuthState({ state: pkce.state, verifier: pkce.verifier, scopes, iat: Date.now() }, gate.email)
    const res = NextResponse.redirect(
      authorizeUrl({
        config,
        redirectUri: m365RedirectUri(new URL(request.url).origin),
        scopes,
        state: pkce.state,
        challenge: pkce.challenge,
        loginHint: gate.email,
      }),
      302,
    )
    res.cookies.set(M365_OAUTH_COOKIE, cookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/codex/m365",
      maxAge: M365_OAUTH_MAX_AGE_SEC,
    })
    return res
  } catch {
    console.error("Codex M365 connect failed")
    return jsonError(500, "connect_failed", "Microsoft 365 sign-in could not start. Try again.")
  }
}
