import { NextRequest, NextResponse } from "next/server"

import { listMyClientIds } from "@/lib/pacing/myCampaigns.server"
import { requirePacingStaff } from "@/lib/pacing/staffGate"

export const dynamic = "force-dynamic"

/** GET: client ids of the signed-in staff member's campaigns, followed plus owned plus those clients' other campaigns (Q372). Staff only. */
export async function GET(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  try {
    return NextResponse.json({ clientIds: await listMyClientIds(staff.email) }, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[api/pacing/my-clients] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
