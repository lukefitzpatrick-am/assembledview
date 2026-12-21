import { NextResponse } from "next/server"
import { countTasksByStatus, estimatedMinutesByStatus } from "@/lib/codex/repo"
import {
  codexFlagGuard,
  requireCodexInternalAccess,
  sessionEmail,
} from "../../_shared"
import { parseTaskListFilters } from "../route"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"

/**
 * GET /api/codex/tasks/status-counts
 * Same filters as GET /api/codex/tasks. One GROUP BY, five buckets.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  try {
    const parsed = await parseTaskListFilters(request)
    if (!parsed.ok) return parsed.error

    const filters = { ...parsed.filters, viewerEmail: sessionEmail(auth.session) }
    const counts = await countTasksByStatus(filters)
    // Board column hours (Q673), only when asked.
    if (new URL(request.url).searchParams.get("with_minutes") === "1") {
      return NextResponse.json({ ...counts, minutes: await estimatedMinutesByStatus(filters) })
    }
    return NextResponse.json(counts)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Count tasks", saved: "read" })
  }
}
