import { NextResponse } from "next/server"
import { expireStaleProposals } from "@/lib/fireflies/proposalRepo"
import {
  codexFlagGuard,
  requireCodexInternalAccess,
} from "../../_shared"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"

/**
 * POST /api/codex/proposals/expire-stale
 * Expires proposed rows older than 21 days. Does not delete them.
 */
export async function POST(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  try {
    const expired = await expireStaleProposals()
    return NextResponse.json({ expired })
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Expire proposals", saved: "unknown" })
  }
}
