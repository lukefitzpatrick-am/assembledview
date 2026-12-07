import { NextRequest, NextResponse } from "next/server"

import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { unmatchedDeliveryForPlan } from "@/lib/pacing/admin/planUnmatchedDelivery"
import { getUnmappedDelivery } from "@/lib/pacing/admin/unmappedDelivery"
import { requireRole } from "@/lib/requireRole"
import { querySnowflake } from "@/lib/snowflake/query"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * D5 step 1: delivery in the last 30 days that carries this plan's number but is
 * on no published line or relabel, unmatched for 2 days or more. Read only.
 * Staff only: admin, and never a client (C-455), like the trafficking page.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const mbaNumber = parseMbaNumber((await params).mba_number)
  if (!mbaNumber) return invalidMbaNumberResponse()

  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response
  if (gate.roles.includes("client")) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  if (!(await isFeatureOn("unmapped_delivery"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  try {
    const { windowDays, rows } = await getUnmappedDelivery(querySnowflake)
    return NextResponse.json({
      mbaNumber,
      windowDays,
      rows: unmatchedDeliveryForPlan(rows, mbaNumber, getMelbourneTodayISO()),
    })
  } catch (err) {
    console.error("[api/mediaplans/unmatched-delivery] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
