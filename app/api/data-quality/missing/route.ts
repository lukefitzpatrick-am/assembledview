import { NextRequest, NextResponse } from "next/server"

import { listMissingToday } from "@/lib/dataQuality/arrivalRecord.server"
import { readStartedStillPlanned } from "@/lib/dataQuality/sources.server"
import { isFeatureOn } from "@/lib/features/server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * The home page notes (`HomeDataNotices`), Postgres only, no Snowflake:
 * sources missing today from the daily arrival record (Q452: missing data
 * only) and published plans started but still Planned (Luke 15 Dec). Admins
 * only. Each read fails soft to an empty list. Switch `data_quality_queue`
 * off: empty lists.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) return NextResponse.json({ missing: [], startedPlanned: [] })
  const [missing, started] = await Promise.allSettled([listMissingToday(), readStartedStillPlanned()])
  if (missing.status === "rejected") console.error("[api/data-quality/missing] missing read failed", missing.reason)
  if (started.status === "rejected") console.error("[api/data-quality/missing] started but still Planned read failed", started.reason)
  return NextResponse.json({
    missing: missing.status === "fulfilled" ? missing.value : [],
    startedPlanned: started.status === "fulfilled" ? started.value : [],
  })
}
