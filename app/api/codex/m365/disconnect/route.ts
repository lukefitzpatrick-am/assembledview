import { NextResponse } from "next/server"
import { deleteM365Connection } from "@/lib/codex/m365Repo"
import { forgetGraphAccessTokens } from "@/lib/codex/m365Token"
import { M365_MY_APPS_URL } from "@/lib/m365/delegatedAuth"
import { jsonError } from "../../_shared"
import { m365Gate } from "../_gate"

export const runtime = "nodejs"

/**
 * POST /api/codex/m365/disconnect (phase 2, switch codex_m365): deletes the
 * session's own connection row at once and forgets cached access tokens.
 * Consent stays on the Microsoft side until the person removes it in My
 * Apps (the response links it).
 */
export async function POST(request: Request) {
  const gate = await m365Gate(request)
  if ("error" in gate) return gate.error
  try {
    const removed = await deleteM365Connection(gate.email)
    forgetGraphAccessTokens(gate.email)
    return NextResponse.json({ disconnected: true, removed, consent_url: M365_MY_APPS_URL })
  } catch {
    console.error("Codex M365 disconnect failed")
    return jsonError(500, "disconnect_failed", "Microsoft 365 could not be disconnected. Try again.")
  }
}
