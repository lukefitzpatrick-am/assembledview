import { NextRequest, NextResponse } from "next/server"

import { listMissingToday } from "@/lib/dataQuality/arrivalRecord.server"
import { isFeatureOn } from "@/lib/features/server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * Sources missing today, from the daily arrival record (Postgres only, no
 * Snowflake): the home page notice (Q452: missing data only). Admins only.
 * Switch `data_quality_queue` off: an empty list.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) return NextResponse.json({ missing: [] })
  try {
    return NextResponse.json({ missing: await listMissingToday() })
  } catch (err) {
    console.error("[api/data-quality/missing] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
