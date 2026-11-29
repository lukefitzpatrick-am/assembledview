import { NextResponse } from "next/server"
import { deleteM365Connection } from "@/lib/codex/m365Repo"
import { forgetGraphAccessTokens } from "@/lib/codex/m365Token"
import { M365_MY_APPS_URL } from "@/lib/m365/delegatedAuth"
import { jsonError, requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { m365SwitchGuard } from "../_gate"

export const runtime = "nodejs"

/**
 * POST /api/codex/m365/disconnect (phase 2, switch codex_m365): deletes the
 * session's own connection row at once and forgets cached access tokens.
 * Consent stays on the Microsoft side until the person removes it in My
 * Apps (the response links it).
 */
export async function POST(request: Request) {
  const off = await m365SwitchGuard()
  if (off) return off
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  try {
    const removed = await deleteM365Connection(email)
    forgetGraphAccessTokens(email)
    return NextResponse.json({ disconnected: true, removed, consent_url: M365_MY_APPS_URL })
  } catch {
    console.error("Codex M365 disconnect failed")
    return jsonError(500, "disconnect_failed", "Microsoft 365 could not be disconnected. Try again.")
  }
}
