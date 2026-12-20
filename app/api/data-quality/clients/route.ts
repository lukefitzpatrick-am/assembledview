import { NextRequest, NextResponse } from "next/server"

import { readAccountNames } from "@/lib/dataQuality/accountNames.server"
import { clientNamesFor } from "@/lib/dataQuality/clientNames.server"
import { connectedReadsFromRows, entityIdsBySource, shapeConnected } from "@/lib/dataQuality/connectedClients"
import { readAssignedAccounts, readConnectedDelivery, readEntityAccounts, readLivePlanLines } from "@/lib/dataQuality/connectedClients.server"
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
 * is an error; the live lines, account names, assigned clients (Platform
 * accounts), each source's account lookup and client names each fail soft (logged, empty); a failed live lines or client names read
 * sets `liveLinesError` and the gap lists are left out.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  const now = melbourneParts()
  const [delivery, live, accounts, assignedRead] = await Promise.allSettled([
    readConnectedDelivery(),
    readLivePlanLines(addDaysISO(now.ymd, -1)),
    readAccountNames(querySnowflake),
    readAssignedAccounts(),
  ])
  if (delivery.status === "rejected") {
    console.error("[api/data-quality/clients] delivery read failed", delivery.reason)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
  if (live.status === "rejected") console.error("[api/data-quality/clients] live plan lines read failed", live.reason)
  if (accounts.status === "rejected") console.error("[api/data-quality/clients] account names read failed", accounts.reason)
  if (assignedRead.status === "rejected") console.error("[api/data-quality/clients] assigned accounts read failed", assignedRead.reason)
  const liveLines = live.status === "fulfilled" ? live.value : []
  let namesFailed = false
  // The account lookups (10 s each, failing soft one by one) and the client names run side by side.
  const [entityAccounts, clientNames] = await Promise.all([
    readEntityAccounts(entityIdsBySource(delivery.value)).catch((err) => {
      console.error("[api/data-quality/clients] account lookups failed", err)
      return {}
    }),
    clientNamesFor(delivery.value.flatMap((r) => (typeof r.MBA === "string" && r.MBA.trim() ? [r.MBA.trim().toLowerCase()] : []))).catch((err) => {
      console.error("[api/data-quality/clients] client names read failed", err)
      namesFailed = true
      return {}
    }),
  ])
  const reads = connectedReadsFromRows(delivery.value, entityAccounts)
  return NextResponse.json({
    now,
    sources: shapeConnected({
      reads,
      liveLines: namesFailed ? [] : liveLines,
      clientNames,
      accountNames: accounts.status === "fulfilled" ? accounts.value : {},
      assigned: assignedRead.status === "fulfilled" ? assignedRead.value : {},
      todayYmd: now.ymd,
    }),
    // Without client names a client delivering on another of its plans would show as a false gap, so the gaps are hidden too.
    liveLinesError: live.status === "rejected" || namesFailed,
  })
}
