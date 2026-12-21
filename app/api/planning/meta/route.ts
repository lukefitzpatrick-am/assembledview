import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { getCachedPlanningMeta } from "@/lib/planning/metaCache"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const dynamic = "force-dynamic"

/**
 * GET /api/planning/meta — waves, segments, channels (+ benches), methodology,
 * engine_params, static lists. Gate: admin | manager. Auth outside unstable_cache.
 */
export async function GET(request: NextRequest) {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response

  try {
    const meta = await getCachedPlanningMeta()
    return NextResponse.json(meta)
  } catch (err) {
    return apiErrorResponse(request, err, { action: "Load planning meta", saved: "read" })
  }
}
