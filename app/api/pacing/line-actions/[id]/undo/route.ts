import { NextRequest, NextResponse } from "next/server"

import { undoLineAction } from "@/lib/pacing/lines/lineActions.server"
import { requirePacingStaff } from "@/lib/pacing/staffGate"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }

/** Undo a Mark as actioned (Q158). Staff only. Stamps undone_at; the row is kept. */
async function handlePOST(request: NextRequest, ctx: Ctx) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  const id = Number((await ctx.params).id)
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: "Bad id" }, { status: 400 })
  try {
    const result = await undoLineAction(id, staff.email)
    if (result === "missing_table") {
      return NextResponse.json({ error: "Mark as actioned needs a database update (0140).", code: "LINE_ACTIONS_NOT_READY" }, { status: 503 })
    }
    if (result === "not_found") return NextResponse.json({ error: "Mark not found or already undone" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/pacing/line-actions/undo] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
