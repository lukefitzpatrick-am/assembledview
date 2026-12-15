import { NextResponse } from "next/server"

import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export const runtime = "nodejs"

/**
 * GET (Q670, Q676): the agency summary on Tasks, Looking at Agency. Open tasks
 * the viewer may see (private projects), by client and by person, with
 * estimated hours against each person's task hours a week. Admins only, like
 * all of Codex.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  if (!auth.roles.includes("admin")) return jsonError(403, "forbidden")
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  try {
    const { loadAgencySummary } = await import("@/lib/codex/agencySummaryRepo")
    return NextResponse.json(await loadAgencySummary(email))
  } catch (error) {
    console.error("Codex agency summary failed:", error)
    return jsonError(500, "agency_summary_failed", "The agency summary did not load. Try again.")
  }
}
