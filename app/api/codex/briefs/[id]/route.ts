import { NextResponse } from "next/server"

import { getBrief } from "@/lib/codex/mondayBrief"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess } from "../../_shared"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * GET /api/codex/briefs/[id] (Codex phase 4): one Monday client brief, where
 * the bell and digest link lands. Gates: codex_v2 off 404, codex_routines off
 * 404, no session 401, not staff 403. Any Codex user may read a brief: it
 * holds no task from a private project.
 */
export async function GET(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_routines"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const id = Number((await context.params).id)
  if (!Number.isSafeInteger(id) || id < 1) return jsonError(400, "bad_request", "Brief id is required.")
  try {
    const brief = await getBrief(id)
    return brief ? NextResponse.json(brief) : jsonError(404, "not_found")
  } catch (error) {
    console.error("Codex brief read failed:", error instanceof Error ? error.message : "unknown")
    return jsonError(500, "brief_failed", "Could not load the brief.")
  }
}
