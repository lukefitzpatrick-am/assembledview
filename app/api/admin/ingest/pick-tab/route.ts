import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/requireRole"
import { pickStagedIngestTab } from "@/lib/mediaplans/ingest/pickIngestTab.server"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const maxDuration = 300

/** Q759: re-read a staged multi-tab file with the one campaign tab the planner picked. Admin only. */
async function handlePOST(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ("response" in auth) {
    return auth.response
  }
  try {
    const body = (await request.json()) as { stageId?: string; sheetName?: string }
    const stageId = String(body.stageId ?? "").trim()
    const sheetName = String(body.sheetName ?? "").trim()
    if (!stageId || !sheetName) {
      return NextResponse.json({ error: "stageId and sheetName required" }, { status: 400 })
    }
    const picked = await pickStagedIngestTab(stageId, sheetName)
    if (!picked.ok) {
      return NextResponse.json(
        { error: picked.error, code: "code" in picked ? picked.code : undefined },
        { status: picked.status },
      )
    }
    return NextResponse.json({ review: picked.review, stageId })
  } catch (e) {
    console.error("[admin/ingest/pick-tab]", e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Pick tab failed" },
      { status: 500 },
    )
  }
}

export const POST = withAdminAudit(handlePOST)
