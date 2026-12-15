import { NextRequest, NextResponse } from "next/server"

import { readFirstSyncs } from "@/lib/dataQuality/arrivalRecord.server"
import { readAccountNames } from "@/lib/dataQuality/accountNames.server"
import { clientNamesFor } from "@/lib/dataQuality/clientNames.server"
import { ignoredKey, listIgnoredNames } from "@/lib/dataQuality/ignoredNames.server"
import { readSourceArrival } from "@/lib/dataQuality/sourceArrival.server"
import { readStartedStillPlanned } from "@/lib/dataQuality/sources.server"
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
 * first sync today from the daily arrival record. Names marked "Not ours"
 * (Q464) leave `unmatched` and come back as `ignored`, with restored ones as
 * history. Admins
 * only, any admin (Q465). Switch `data_quality_queue` off: 404. A failed
 * unmatched read still returns the grid, with `unmatchedError`. Also lists
 * published plans started but still Planned (Q563); a failed read lists none.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  const now = melbourneParts()
  const [arrival, unmatched, first, ignoredRead, accounts, startedRead] = await Promise.allSettled([
    readSourceArrival(),
    getUnmappedDelivery(querySnowflake),
    readFirstSyncs(now.ymd),
    listIgnoredNames(),
    readAccountNames(querySnowflake),
    readStartedStillPlanned(),
  ])
  if (arrival.status === "rejected") {
    console.error("[api/data-quality/sources] arrival read failed", arrival.reason)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
  if (unmatched.status === "rejected") console.error("[api/data-quality/sources] unmatched read failed", unmatched.reason)
  // The daily record's first sync today decides "late" (Q458); without one, a file's first file does.
  const firstSyncs = first.status === "fulfilled" ? first.value : new Map()
  if (startedRead.status === "rejected") console.error("[api/data-quality/sources] started but still Planned read failed", startedRead.reason)
  if (ignoredRead.status === "rejected") console.error("[api/data-quality/sources] ignored names read failed", ignoredRead.reason)
  const ignored = ignoredRead.status === "fulfilled" ? ignoredRead.value : []
  const hidden = new Set(ignored.filter((i) => !i.restoredAt).map((i) => ignoredKey(i.channel, i.platformEntityId)))
  const unmatchedRows = unmatched.status === "fulfilled" ? unmatched.value.rows.filter((u) => !hidden.has(ignoredKey(u.channel, u.platformEntityId))) : []
  // Group labels for the names (Luke 15 Dec); a failed lookup only loses the names, never the page.
  const clientNames = await clientNamesFor(unmatchedRows.flatMap((u) => (u.suggestion.mba ? [u.suggestion.mba] : []))).catch((err) => {
    console.error("[api/data-quality/sources] client names read failed", err)
    return {}
  })
  return NextResponse.json({
    now,
    sources: arrival.value.map((s) => ({ ...s, firstSyncedAt: firstSyncs.get(s.key) ?? null })),
    unmatched: unmatchedRows,
    clientNames,
    // Search account id -> Google Ads account name, for the group labels (Luke 15 Dec).
    accountNames: accounts.status === "fulfilled" ? accounts.value.google_ads : {},
    ignored,
    unmatchedError: unmatched.status === "rejected",
    startedPlanned: startedRead.status === "fulfilled" ? startedRead.value : [],
  })
}
