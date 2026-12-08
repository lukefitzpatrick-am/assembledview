import { NextRequest, NextResponse } from "next/server"

import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { displayNameFromEmail } from "@/lib/email/address"
import { isLineIssueKind } from "@/lib/pacing/lines/lineActions"
import { createLineAction, listActiveLineActions } from "@/lib/pacing/lines/lineActions.server"
import { requirePacingStaff } from "@/lib/pacing/staffGate"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Mark as actioned on Pacing Today (Q158, 0140). Staff only.
 *   GET  ?asOfDate=  { ready, marks }  marks whose 3 working day window covers that day
 *   POST { mbaNumber, lineItemId, issueKind, note? }  { mark }
 * Before 0140: GET answers ready false with no marks; POST answers 503.
 */
export async function GET(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  const asked = request.nextUrl.searchParams.get("asOfDate")?.trim() ?? ""
  const viewDay = ISO_DAY.test(asked) ? asked : getMelbourneTodayISO()
  try {
    const marks = await listActiveLineActions(viewDay)
    return NextResponse.json({ ready: marks !== null, marks: marks ?? [] }, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[api/pacing/line-actions] GET failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const mbaNumber = typeof body?.mbaNumber === "string" ? body.mbaNumber.trim() : ""
  const lineItemId = typeof body?.lineItemId === "string" ? body.lineItemId.trim() : ""
  const note = typeof body?.note === "string" ? body.note : null
  if (!mbaNumber || !lineItemId || lineItemId.length > 200 || !isLineIssueKind(body?.issueKind)) {
    return NextResponse.json({ error: "mbaNumber, lineItemId and a known issueKind are required" }, { status: 400 })
  }
  try {
    const result = await createLineAction({
      mbaNumber,
      lineItemId,
      issueKind: body.issueKind,
      email: staff.email,
      name: staff.name ?? displayNameFromEmail(staff.email),
      note,
    })
    if (result.status === "missing_table") {
      return NextResponse.json({ error: "Mark as actioned needs a database update (0140).", code: "LINE_ACTIONS_NOT_READY" }, { status: 503 })
    }
    if (result.status === "not_found") return NextResponse.json({ error: "Campaign not found" }, { status: 404 })
    return NextResponse.json({ mark: result.mark }, { status: 201 })
  } catch (err) {
    console.error("[api/pacing/line-actions] POST failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
