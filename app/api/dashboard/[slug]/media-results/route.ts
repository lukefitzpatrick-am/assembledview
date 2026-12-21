import { NextRequest, NextResponse } from "next/server"

import { clientIdForSlug, loadMediaResults } from "@/lib/clients/mediaResults.server"
import { parseIsoDateOnlyStrict } from "@/lib/dashboard/campaignDateRange"
import { sydneyYmdFromUtcInstant } from "@/lib/myhours/sydneyWeek"
import { requireRole } from "@/lib/requireRole"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const dynamic = "force-dynamic"

/** Longest range the hub asks for: two financial years. */
const MAX_DAYS = 731

/**
 * Media and results on the client hub Overview (Q370-Q376). Staff only for now
 * (Q374): admin only, so unscoped by client. Clients never reach it.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const auth = await requireRole(req, ["admin"])
  if ("response" in auth) return auth.response
  try {
    const { slug } = await params
    const from = parseIsoDateOnlyStrict(req.nextUrl.searchParams.get("from"))
    const toParam = parseIsoDateOnlyStrict(req.nextUrl.searchParams.get("to"))
    if (!from || !toParam || toParam < from) {
      return NextResponse.json({ error: "bad date range" }, { status: 400 })
    }
    const today = sydneyYmdFromUtcInstant(new Date())
    // A range wholly in the future has no results yet: nothing to read, not a bad request.
    if (from > today) return NextResponse.json({ results: null, ga4: { connected: false, rows: [] } })
    const to = toParam > today ? today : toParam
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) {
      return NextResponse.json({ error: "bad date range" }, { status: 400 })
    }
    const clientId = await clientIdForSlug(slug)
    if (clientId == null) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json(await loadMediaResults({ clientId, window: { from, to } }))
  } catch (error) {
    return apiErrorResponse(req, error, { action: "Load media results", saved: "read" })
  }
}
