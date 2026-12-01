import { NextRequest, NextResponse } from "next/server"
import {
  FinanceBillingWriteError,
  createFinanceBillingLineItem,
} from "@/lib/data/writeFinance"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { sessionEditorName } from "@/lib/finance/writeFinanceAuditEdits"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const maxDuration = 60

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const editor = sessionEditorName(gate)
  if (!editor) return NextResponse.json({ error: "no_editor" }, { status: 403 })

  try {
    const body = (await request.json()) as Record<string, unknown>
    const payload = await createFinanceBillingLineItem(body, editor)
    return NextResponse.json(payload, { status: 201 })
  } catch (error: unknown) {
    if (error instanceof FinanceBillingWriteError) {
      const status =
        error.code === "NOT_FOUND"
          ? 404
          : error.code === "XERO_KEY_REFUSED" || error.code === "APPROVED_FROZEN"
            ? 409
            : 400
      return NextResponse.json(
        { error: error.code, details: error.message, field: error.field ?? null },
        { status }
      )
    }
    return NextResponse.json(
      {
        error: "Failed to create line item",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}

export const POST = withAdminAudit(handlePOST)
