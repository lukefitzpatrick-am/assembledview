import { NextResponse } from "next/server"
import { getGraphAccessToken } from "@/lib/codex/m365Token"
import { tokenRefusal } from "@/lib/codex/m365Links"
import { M365_FEATURE_SCOPES, M365AuthError } from "@/lib/m365/delegatedAuth"
import { mailQuery, searchMail } from "@/lib/m365/graphItems"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { jsonError, requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { m365SwitchGuard } from "../_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/m365/mail?q= (phase 2, switch codex_m365): searches the
 * session person's own mailbox (Mail.ReadBasic: subject, sender and date,
 * never the body), at most 15. 409 with `connect_url` when they haven't
 * connected or allowed mail yet.
 */
export async function GET(request: Request) {
  const off = await m365SwitchGuard()
  if (off) return off
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const q = mailQuery(new URL(request.url).searchParams.get("q"))
  if (!q) return jsonError(400, "invalid_query", "Type a few words to search your email.")
  try {
    const token = await getGraphAccessToken(request, [M365_FEATURE_SCOPES.mail])
    if (!token.ok) {
      const { status, error, message, connect_url } = tokenRefusal(token, "mail")
      return NextResponse.json(connect_url ? { error, message, connect_url } : { error, message }, { status })
    }
    const items = await searchMail(createFetchGraphTransport(), token.accessToken, q)
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error(`Codex M365 mail search failed: ${error instanceof M365AuthError ? error.code : "server_error"}`)
    return jsonError(502, "m365_failed", "Microsoft 365 didn't answer. Try again.")
  }
}
