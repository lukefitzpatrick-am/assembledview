import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { fetchScopeOfWorkByIdFromPostgres, setScopeOfWorkStage } from "@/lib/data/writeScopeOfWork"
import { planScopeStageMove } from "@/lib/scopes/scopeStage"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

/**
 * POST /api/scopes-of-work/[id]/stage: move a scope to its next stage.
 * Body: { to, signed_by_name, signed_on, signed_file_url } to mark it Signed,
 * { to, closed_month: "YYYY-MM", closed_reason } to close it. Any admin (Q208).
 */
async function handlePOST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response

  const { id } = await params
  const rowId = Number(id)
  if (!Number.isInteger(rowId) || rowId <= 0) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  }

  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 })
    }
    const current = await fetchScopeOfWorkByIdFromPostgres(rowId)
    if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 })

    const actor = typeof gate.session?.user?.email === "string" ? gate.session.user.email.trim().toLowerCase() : null
    const currentStatus = current.project_status == null ? null : String(current.project_status)
    const move = planScopeStageMove(currentStatus, body, actor)
    if (!move.ok) return NextResponse.json({ error: move.error }, { status: 400 })

    const updated = await setScopeOfWorkStage(rowId, currentStatus, move.patch)
    if (!updated) {
      return NextResponse.json({ error: "Someone else changed this scope. Reload and try again." }, { status: 409 })
    }
    return NextResponse.json(updated)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Change scope stage", saved: "unknown" })
  }
}

export const POST = withAdminAudit(handlePOST)
