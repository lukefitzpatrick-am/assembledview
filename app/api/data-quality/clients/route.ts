import { NextRequest, NextResponse } from "next/server"

import { readAccountNames } from "@/lib/dataQuality/accountNames.server"
import { clientNamesFor } from "@/lib/dataQuality/clientNames.server"
import { connectedReadsFromRows, metaAdSetIds, shapeConnected } from "@/lib/dataQuality/connectedClients"
import { readConnectedDelivery, readLivePlanLines, readMetaAccounts } from "@/lib/dataQuality/connectedClients.server"
import { addDaysISO } from "@/lib/dates/civil"
import { melbourneParts } from "@/lib/dates/melbourne"
import { requireRole } from "@/lib/requireRole"
import { querySnowflake } from "@/lib/snowflake/query"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Data quality > Connected clients (Luke 16 Dec): who is coming through each
 * source in the last 30 days, and clients with a live line on a source but no
 * data from it. Read only. Admins only, as Sources. Only a failed delivery read
 * is an error; the live lines, account names, Meta accounts and client names
 * each fail soft (logged, empty); a failed live lines or client names read
 * sets `liveLinesError` and the gap lists are left out.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  const now = melbourneParts()
  const [delivery, live, accounts] = await Promise.allSettled([
    readConnectedDelivery(),
    readLivePlanLines(addDaysISO(now.ymd, -1)),
    readAccountNames(querySnowflake),
  ])
  if (delivery.status === "rejected") {
    console.error("[api/data-quality/clients] delivery read failed", delivery.reason)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
  if (live.status === "rejected") console.error("[api/data-quality/clients] live plan lines read failed", live.reason)
  if (accounts.status === "rejected") console.error("[api/data-quality/clients] account names read failed", accounts.reason)
  const liveLines = live.status === "fulfilled" ? live.value : []
  const metaAccounts = await readMetaAccounts(metaAdSetIds(delivery.value)).catch((err) => {
    console.error("[api/data-quality/clients] Meta ad accounts read failed", err)
    return null
  })
  const reads = connectedReadsFromRows(delivery.value, metaAccounts)
  let namesFailed = false
  const clientNames = await clientNamesFor(reads.flatMap((r) => (r.mba ? [r.mba] : []))).catch((err) => {
    console.error("[api/data-quality/clients] client names read failed", err)
    namesFailed = true
    return {}
  })
  return NextResponse.json({
    now,
    sources: shapeConnected({
      reads,
      liveLines: namesFailed ? [] : liveLines,
      clientNames,
      accountNames: accounts.status === "fulfilled" ? accounts.value : { google_ads: {}, meta: {} },
      todayYmd: now.ymd,
    }),
    // Without client names a client delivering on another of its plans would show as a false gap, so the gaps are hidden too.
    liveLinesError: live.status === "rejected" || namesFailed,
  })
}
