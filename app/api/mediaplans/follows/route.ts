import { NextRequest, NextResponse } from "next/server"

import { listFollowedMbas } from "@/lib/campaignFollows/store.server"
import { followerEmail, NO_EMAIL_RESPONSE } from "@/lib/campaignFollows/http"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * GET: the MBA numbers the signed-in staff member follows. Staff only.
 * Before 0138 it answers `{ mbas: [], ready: false }` so lists still load.
 */
export async function GET(request: NextRequest) {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response
  const email = await followerEmail(gate)
  if (!email) return NO_EMAIL_RESPONSE()
  try {
    const mbas = await listFollowedMbas(email)
    return NextResponse.json({ mbas: mbas ?? [], ready: mbas !== null })
  } catch (err) {
    console.error("[api/mediaplans/follows GET]", err)
    return NextResponse.json({ error: "Could not load the campaigns you follow" }, { status: 500 })
  }
}
