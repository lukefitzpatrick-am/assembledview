import { NextRequest, NextResponse } from "next/server"

import { readFirstSyncs } from "@/lib/dataQuality/arrivalRecord.server"
import { readSourceArrival } from "@/lib/dataQuality/sourceArrival.server"
import { melbourneParts } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { getUnmappedDelivery } from "@/lib/pacing/admin/unmappedDelivery"
import { requireRole } from "@/lib/requireRole"
import { querySnowflake } from "@/lib/snowflake/query"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Data quality > Sources (Q452-469): read only. Arrival by source for 14 days
 * and the unmatched names behind it (the Relabel tab's 30-day read), with the
 * first sync today from the daily arrival record. Admins
 * only, any admin (Q465). Switch `data_quality_queue` off: 404. A failed
 * unmatched read still returns the grid, with `unmatchedError`.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  const now = melbourneParts()
  const [arrival, unmatched, first] = await Promise.allSettled([
    readSourceArrival(),
    getUnmappedDelivery(querySnowflake),
    readFirstSyncs(now.ymd),
  ])
  if (arrival.status === "rejected") {
    console.error("[api/data-quality/sources] arrival read failed", arrival.reason)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
  if (unmatched.status === "rejected") console.error("[api/data-quality/sources] unmatched read failed", unmatched.reason)
  // The daily record's first sync today decides "late" (Q458); without one, a file's first file does.
  const firstSyncs = first.status === "fulfilled" ? first.value : new Map()
  return NextResponse.json({
    now,
    sources: arrival.value.map((s) => ({ ...s, firstSyncedAt: firstSyncs.get(s.key) ?? null })),
    unmatched: unmatched.status === "fulfilled" ? unmatched.value.rows : [],
    unmatchedError: unmatched.status === "rejected",
  })
}
