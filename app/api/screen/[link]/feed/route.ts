import { NextResponse, type NextRequest } from "next/server"

import { isFeatureOn } from "@/lib/features/server"
import { latestSnapshot, resolveScreenLink } from "@/lib/screen/store.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * Wall screen feed (wall screen D6). No session: the signed device link in
 * the path is the authorisation (verifyScreenLinkToken, then the
 * screen_links row must be active). Returns only the stored aggregate
 * snapshot: client names and counts, never a dollar amount (D1), never plan
 * detail. 404 for a bad, revoked or expired link; 503 with the switch off.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ link: string }> }) {
  const { link } = await params
  // Switch off: 503, so the TV keeps its last loop instead of saying the link has ended.
  if (!(await isFeatureOn("wall_screen"))) return NextResponse.json({ error: "paused" }, { status: 503, headers: NO_STORE })
  const active = await resolveScreenLink(link)
  if (!active) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE })
  try {
    const snapshot = await latestSnapshot()
    return NextResponse.json({ snapshot }, { headers: NO_STORE })
  } catch (err) {
    console.error("[screen-feed]", err)
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE })
  }
}
