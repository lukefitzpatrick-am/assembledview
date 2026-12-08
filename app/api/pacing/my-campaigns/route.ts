import { NextRequest, NextResponse } from "next/server"

import { listMyCampaigns } from "@/lib/pacing/myCampaigns.server"
import { requirePacingStaff } from "@/lib/pacing/staffGate"

export const dynamic = "force-dynamic"

/** GET: the signed-in staff member's campaigns, followed plus owned (Q152). Staff only. */
export async function GET(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  try {
    return NextResponse.json(await listMyCampaigns(staff.email), { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[api/pacing/my-campaigns] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
