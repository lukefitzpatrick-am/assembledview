import { NextResponse } from "next/server"
import { readTriage } from "@/lib/codex/triageRepo"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export const runtime = "nodejs"

/**
 * GET /api/codex/triage (roadmap phase 1, P1-5, switch codex_triage): open
 * meeting actions the viewer can see, grouped by assignee then meeting, each
 * meeting with the client's plans live on its date as suggestions.
 * `{ groups, total, truncated }`; at most 1,000 tasks.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_triage"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  try {
    return NextResponse.json(await readTriage(email))
  } catch (error) {
    console.error("Codex triage read failed:", error)
    return jsonError(500, "triage_failed", "Triage could not load. Try again.")
  }
}
