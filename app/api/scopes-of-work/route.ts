import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { readScopeOfWork } from "@/lib/data/readFinance"
import { createScopeOfWork, ScopeIdTakenError } from "@/lib/data/writeScopeOfWork"
import { resolveScopeStage, SCOPE_CREATE_STAGES } from "@/lib/scopes/scopeStage"
import { isBillShape, isScopeType } from "@/lib/scopes/scopeTemplates"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, ["admin"])
    if ("response" in gate) return gate.response

    const { searchParams } = new URL(req.url)
    const status = searchParams.get("status")

    const data = await readScopeOfWork({ projectStatus: status })

    return NextResponse.json(data)
  } catch (error) {
    console.error("Failed to fetch scopes of work:", error)
    return NextResponse.json(
      { error: "Failed to fetch scopes of work" },
      { status: 500 }
    )
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const gate = await requireRole(req, ["admin"])
    if ("response" in gate) return gate.response

    const body = await req.json()

    const requiredFields = [
      "client_name",
      "contact_name",
      "contact_email",
      "scope_date",
      "project_name",
      "project_status",
    ]

    const missingFields = requiredFields.filter((field) => !body[field])

    if (missingFields.length > 0) {
      return NextResponse.json(
        { error: "Missing required fields", details: missingFields },
        { status: 400 }
      )
    }

    const stage = resolveScopeStage(body.project_status)
    if (!stage || !SCOPE_CREATE_STAGES.includes(stage)) {
      return NextResponse.json(
        { error: "A new scope is saved as Draft or With client. Sign or close it from the scope page." },
        { status: 400 }
      )
    }

    if (!isScopeType(body.scope_type) || !isBillShape(body.bill_shape)) {
      return NextResponse.json({ error: "Pick the scope's type and how it bills" }, { status: 400 })
    }

    const created = await createScopeOfWork({
      client_name: body.client_name,
      contact_name: body.contact_name,
      contact_email: body.contact_email,
      scope_date: body.scope_date,
      project_name: body.project_name,
      project_status: stage,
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
    })

    return NextResponse.json(created, { status: 201 })
  } catch (error) {
    if (error instanceof ScopeIdTakenError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    console.error("Failed to create scope of work:", error)
    return NextResponse.json(
      {
        error: "Failed to create scope of work",
        message: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}

export const POST = withAdminAudit(handlePOST)
