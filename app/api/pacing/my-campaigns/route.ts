import { NextRequest, NextResponse } from "next/server"

import { listMyCampaigns } from "@/lib/pacing/myCampaigns.server"
import { requirePacingStaff } from "@/lib/pacing/staffGate"

export const dynamic = "force-dynamic"

/** GET: the signed-in staff member's campaigns, followed plus owned plus those clients' other campaigns (Q152). Staff only. */
export async function GET(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  try {
    const t0 = Date.now()
    const mine = await listMyCampaigns(staff.email)
    // The Campaigns list waits for this, so say when it is slow.
    const ms = Date.now() - t0
    if (ms > 1000) console.warn(`[api/pacing/my-campaigns] slow: ${ms} ms`)
    return NextResponse.json(mine, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[api/pacing/my-campaigns] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
