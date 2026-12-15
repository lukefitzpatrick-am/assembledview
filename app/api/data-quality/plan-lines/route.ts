import { NextRequest, NextResponse } from "next/server"

import { readPlanLines } from "@/lib/dataQuality/planLines.server"
import { isFeatureOn } from "@/lib/features/server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * Data quality > Sources "Link to plan line" pickers (Luke 15 Dec): the
 * published plan lines a warehouse channel can link to, with client and plan.
 * Read only. Admins only, any admin (Q465). Switch `data_quality_queue` off: 404.
 * `?channel=<Snowflake CHANNEL>`, e.g. "Search - Google Ads".
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  const channel = request.nextUrl.searchParams.get("channel")?.trim() ?? ""
  if (!channel || channel.length > 100) return NextResponse.json({ error: "bad_channel" }, { status: 400 })
  try {
    return NextResponse.json({ lines: await readPlanLines(channel) })
  } catch (err) {
    console.error("[api/data-quality/plan-lines] read failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
