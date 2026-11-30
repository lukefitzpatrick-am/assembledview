import { NextResponse } from "next/server"
import { readM365Connection } from "@/lib/codex/m365Repo"
import { codexM365Config, hasScopes, M365_FEATURE_SCOPES } from "@/lib/m365/delegatedAuth"
import { jsonError, requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { m365SwitchGuard } from "../_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/m365/status (phase 2, switch codex_m365): the session's own
 * connection: the account, the scopes granted and which features are ready.
 * Never the token.
 */
export async function GET(request: Request) {
  const off = await m365SwitchGuard()
  if (off) return off
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  try {
    const conn = await readM365Connection(email)
    return NextResponse.json({
      configured: codexM365Config() != null,
      connected: conn != null,
      account: conn?.msAccount ?? null,
      scopes: conn?.scopes ?? [],
      features: {
        mail: conn ? hasScopes(conn.scopes, [M365_FEATURE_SCOPES.mail]) : false,
        files: conn ? hasScopes(conn.scopes, [M365_FEATURE_SCOPES.files]) : false,
        search: conn ? hasScopes(conn.scopes, [M365_FEATURE_SCOPES.search]) : false,
      },
      connected_at: conn?.createdAt ?? null,
      last_used_at: conn?.lastUsedAt ?? null,
    })
  } catch {
    console.error("Codex M365 status read failed")
    return jsonError(500, "status_failed", "Microsoft 365 status could not load. Try again.")
  }
}
