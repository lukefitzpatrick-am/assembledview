import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import {
  fetchScopeOfWorkByIdFromPostgres,
  listScopeOfWorkVersions,
  ScopeIdTakenError,
  updateScopeOfWork,
} from "@/lib/data/writeScopeOfWork"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireRole(request, ["admin"])
    if ("response" in gate) return gate.response

    const { id } = await params
    const rowId = Number(id)
    if (!Number.isFinite(rowId) || rowId <= 0) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const row = await fetchScopeOfWorkByIdFromPostgres(rowId)
    if (!row) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    // Earlier versions (number, when, who), oldest first.
    return NextResponse.json({ ...row, versions: await listScopeOfWorkVersions(rowId) })
  } catch (error) {
    console.error("Failed to fetch scope of work:", error)
    return NextResponse.json(
      { error: "Failed to fetch scope of work" },
      { status: 500 }
    )
  }
}

async function handlePUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireRole(request, ["admin"])
    if ("response" in gate) return gate.response

    const { id } = await params
    const rowId = Number(id)
    if (!Number.isFinite(rowId) || rowId <= 0) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const body = await request.json()
    const actor = typeof gate.session?.user?.email === "string" ? gate.session.user.email.trim().toLowerCase() : null
    // The stage, version and sign-off are not taken from the body.
    const updated = await updateScopeOfWork(rowId, {
      client_name: body.client_name,
      contact_name: body.contact_name,
      contact_email: body.contact_email,
      scope_date: body.scope_date,
      project_name: body.project_name,
      project_status: body.project_status,
      project_overview: body.project_overview || "",
      deliverables: body.deliverables || "",
      tasks_steps: body.tasks_steps || "",
      timelines: body.timelines || "",
      responsibilities: body.responsibilities || "",
      requirements: body.requirements || "",
      assumptions: body.assumptions || "",
      exclusions: body.exclusions || "",
      cost: body.cost || [],
      payment_terms_and_conditions: body.payment_terms_and_conditions || "",
      billing_schedule: body.billing_schedule ?? null,
      scope_id: body.scope_id || "",
      scope_type: body.scope_type,
      bill_shape: body.bill_shape,
      valued_at: body.valued_at,
    }, actor)
    if (!updated) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof ScopeIdTakenError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    console.error("Failed to update scope of work:", error)
    return NextResponse.json(
      {
        error: "Failed to update scope of work",
        message: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}

export const PUT = withAdminAudit(handlePUT)
