import { NextRequest, NextResponse } from "next/server"
import {
  FinanceBillingWriteError,
  deleteFinanceBillingLineItemById,
  patchFinanceBillingLineItemById,
} from "@/lib/data/writeFinance"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { sessionEditorName } from "@/lib/finance/writeFinanceAuditEdits"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const maxDuration = 60

function writeErrorStatus(error: FinanceBillingWriteError): number {
  if (error.code === "NOT_FOUND") return 404
  if (error.code === "XERO_KEY_REFUSED" || error.code === "APPROVED_FROZEN") return 409
  return 400
}

async function handlePATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const editor = sessionEditorName(gate)
  if (!editor) return NextResponse.json({ error: "no_editor" }, { status: 403 })

  try {
    const { id } = await context.params
    const body = (await request.json()) as Record<string, unknown>
    const payload = await patchFinanceBillingLineItemById(Number(id), body, editor)
    return NextResponse.json(payload)
  } catch (error: unknown) {
    if (error instanceof FinanceBillingWriteError) {
      return NextResponse.json(
        { error: error.code, details: error.message, field: error.field ?? null },
        { status: writeErrorStatus(error) }
      )
    }
    return NextResponse.json(
      {
        error: "Failed to update line item",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}

async function handleDELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const editor = sessionEditorName(gate)
  if (!editor) return NextResponse.json({ error: "no_editor" }, { status: 403 })

  try {
    const { id } = await context.params
    await deleteFinanceBillingLineItemById(Number(id), editor)
    return NextResponse.json({ ok: true })
  } catch (error: unknown) {
    if (error instanceof FinanceBillingWriteError) {
      return NextResponse.json(
        { error: error.code, details: error.message, field: error.field ?? null },
        { status: writeErrorStatus(error) }
      )
    }
    return NextResponse.json(
      {
        error: "Failed to delete line item",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}

export const PATCH = withAdminAudit(handlePATCH)
export const DELETE = withAdminAudit(handleDELETE)
