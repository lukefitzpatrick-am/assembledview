import { NextRequest, NextResponse } from "next/server"

import { resolveAdminPacingDays } from "@/lib/pacing/countTo"
import { buildPacingLines } from "@/lib/pacing/lines/buildPacingLines"
import type { PacingLinesResponse } from "@/lib/pacing/lines/types"
import { requirePacingAccess } from "@/lib/pacing/pacingAuth"
import { resolveClientSlugs } from "@/lib/pacing/scope/resolveClientSlugs"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * GET /api/pacing/lines
 *
 * Every line on a campaign listed on admin pacing, for Today and All live lines.
 * Query: asOfDate? (view day, Melbourne today by default). Counts to the day before.
 * Tenant scope comes from `requirePacingAccess`; only admin is unscoped.
 */
export async function GET(request: NextRequest) {
  const gate = await requirePacingAccess(request)
  if (!gate.ok) return gate.response

  const url = new URL(request.url)
  const { asOfDate, countToDate } = resolveAdminPacingDays(url.searchParams.get("asOfDate"))
  const allowedClientSlugs =
    gate.allowedClientIds === null ? null : new Set(await resolveClientSlugs(gate.allowedClientIds))

  try {
    const built = await buildPacingLines({ asOfDate, countToDate, allowedClientSlugs })
    // FC12 and staff-only direct metrics (actual platform, variance): a scoped
    // user gets neither. Admin is unscoped.
    const lines =
      allowedClientSlugs === null
        ? built
        : built.map(({ fixedCostFrom: _staffOnly, ...line }) => ({ ...line, metrics: [] }))
    const body: PacingLinesResponse = { asOfDate, countToDate, lines }
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[api/pacing/lines] failed", err)
    const timedOut = err instanceof Error && /timeout|timed out/.test(err.message)
    return NextResponse.json(
      { error: timedOut ? "source_timeout" : "internal_error", detail: timedOut ? (err as Error).message : undefined },
      { status: timedOut ? 503 : 500 },
    )
  }
}
