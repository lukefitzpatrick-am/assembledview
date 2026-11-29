import { NextResponse } from "next/server"
import { readM365Connection } from "@/lib/codex/m365Repo"
import { codexM365Config, hasScopes, M365_FEATURE_SCOPES } from "@/lib/m365/delegatedAuth"
import { jsonError } from "../../_shared"
import { m365Gate } from "../_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/m365/status (phase 2, switch codex_m365): the session's own
 * connection: the account, the scopes granted and which features are ready.
 * Never the token.
 */
export async function GET(request: Request) {
  const gate = await m365Gate(request)
  if ("error" in gate) return gate.error
  try {
    const conn = await readM365Connection(gate.email)
    return NextResponse.json({
      configured: codexM365Config() != null,
      connected: conn != null,
      account: conn?.msAccount ?? null,
      scopes: conn?.scopes ?? [],
      features: {
        mail: conn ? hasScopes(conn.scopes, [M365_FEATURE_SCOPES.mail]) : false,
        files: conn ? hasScopes(conn.scopes, [M365_FEATURE_SCOPES.files]) : false,
      },
      connected_at: conn?.createdAt ?? null,
      last_used_at: conn?.lastUsedAt ?? null,
    })
  } catch {
    console.error("Codex M365 status read failed")
    return jsonError(500, "status_failed", "Microsoft 365 status could not load. Try again.")
  }
}
