import { NextResponse } from "next/server"
import { getTeamWeekTimeSummary } from "@/lib/myhours/timeSummary"
import {
  codexFlagGuard,
  requireCodexInternalAccess,
  sessionEmail,
} from "../../_shared"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"

/**
 * GET /api/codex/time/team-week
 * Per roster member: Sydney-week hours + open/overdue task counts + unmapped_count.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  try {
    const summary = await getTeamWeekTimeSummary(undefined, undefined, sessionEmail(auth.session))
    return NextResponse.json(summary)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load team-week time", saved: "read" })
  }
}
