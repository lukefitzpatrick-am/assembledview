import { NextResponse } from "next/server"
import { toMelbourneDateString } from "@/lib/dates/melbourne"
import { parseLinkTarget } from "@/lib/codex/links"
import { readWorkView } from "@/lib/codex/workViewRepo"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export const runtime = "nodejs"

/**
 * GET /api/codex/work?kind=client|mba&ref= (roadmap phase 1, P1-7, switch
 * codex_work_views): recent meetings with open actions and the plans live now
 * or next with open task counts, for one client or MBA. Counts only tasks the
 * viewer can see. 404 for an unknown MBA.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_work_views"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const params = new URL(request.url).searchParams
  const target = parseLinkTarget(params.get("kind"), params.get("ref"))
  if (!target || (target.kind !== "client" && target.kind !== "mba")) {
    return jsonError(400, "invalid_target", "Give kind client or mba and a ref.")
  }
  try {
    const view = await readWorkView(target.kind, target.ref, email, toMelbourneDateString(new Date()))
    if (!view) return jsonError(404, "not_found", "That MBA was not found.")
    return NextResponse.json(view)
  } catch (error) {
    console.error("Codex work view read failed:", error)
    return jsonError(500, "work_view_failed", "The work view could not load. Try again.")
  }
}
