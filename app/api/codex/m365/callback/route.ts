import { NextResponse } from "next/server"
import { readOwnAliases, saveM365Connection } from "@/lib/codex/m365Repo"
import { forgetGraphAccessTokens } from "@/lib/codex/m365Token"
import { codexM365Config, exchangeCode, M365AuthError, matchingAccount, mergeScopes, readMe } from "@/lib/m365/delegatedAuth"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { M365_OAUTH_COOKIE, openOAuthState } from "@/lib/m365/oauthState"
import { sealToken } from "@/lib/m365/tokenCrypto"
import { jsonError, requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { m365SwitchGuard, m365RedirectUri, readCookie, tasksReturnPath } from "../_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/m365/callback (phase 2, switch codex_m365): Microsoft sends
 * the person back here. The sealed cookie must open for this session and
 * match the state. The Microsoft account must be the session's person (mail
 * or UPN equals the session email or a roster alias); anything else is
 * refused and nothing is stored. Always answers with a redirect to Tasks,
 * carrying only an outcome word.
 */
export async function GET(request: Request) {
  const off = await m365SwitchGuard()
  if (off) return off
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const origin = new URL(request.url).origin
  const back = (outcome: string) => {
    const res = NextResponse.redirect(new URL(tasksReturnPath(outcome), origin), 302)
    res.cookies.set(M365_OAUTH_COOKIE, "", { httpOnly: true, path: "/api/codex/m365", maxAge: 0 })
    return res
  }
  const config = codexM365Config()
  if (!config) return back("not_configured")
  const params = new URL(request.url).searchParams
  const state = await openOAuthState(readCookie(request, M365_OAUTH_COOKIE), email, params.get("state"), Date.now())
  if (!state) return back("expired")
  if (params.get("error")) return back("declined")
  const code = params.get("code")
  if (!code) return back("declined")

  const transport = createFetchGraphTransport()
  try {
    const tokens = await exchangeCode({
      config,
      transport,
      code,
      verifier: state.verifier,
      redirectUri: m365RedirectUri(origin),
      scopes: state.scopes,
    })
    if (!tokens.refreshToken) return back("no_refresh_token")
    const me = await readMe(transport, tokens.accessToken)
    const account = matchingAccount(me, email, await readOwnAliases(email))
    if (!account) return back("wrong_account")
    await saveM365Connection({
      ownerEmail: email,
      tenantId: config.tenantId,
      msUserId: me.id,
      msAccount: account,
      sealed: await sealToken(tokens.refreshToken, email),
      scopes: tokens.scopes.length ? mergeScopes(tokens.scopes) : state.scopes,
    })
    forgetGraphAccessTokens(email)
    return back("connected")
  } catch (error) {
    console.error(`Codex M365 callback failed: ${error instanceof M365AuthError ? error.code : "server_error"}`)
    return back("failed")
  }
}
