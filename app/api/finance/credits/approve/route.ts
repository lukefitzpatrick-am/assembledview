/**
 * S11 (switch `billing_credits`): a finance admin approves a credit note so
 * Send to accounts lists it. The same person who approves invoices approves
 * credits (Luke, 30 Nov 2026): never a planner, a client or AVA. Unscoped
 * (admin). Approves only an unapproved, unsent `credit:` record, at its own
 * total and lines.
 */
import { NextRequest, NextResponse } from "next/server"

import { getDb } from "@/db"
import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { hasResolvableAuditUserId } from "@/lib/auth/teamMemberAuditId"
import { FinanceBillingWriteError, setFinanceBillingRecordApproved } from "@/lib/data/writeFinance"
import { isMarkerApplied } from "@/lib/db/markers"
import { isFeatureOn } from "@/lib/features/server"
import { APPROVED_LINES_MARKER } from "@/lib/finance/approvedPackLines"
import { hashBilledLineSet, toBilledLineSnapshots } from "@/lib/finance/billedDrift"
import { isCreditInvoiceKey, loadCreditRecordsForMonth } from "@/lib/finance/credits"
import { writeStatusChangeEdit } from "@/lib/finance/writeFinanceAuditEdits"
import { toCents } from "@/lib/money"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("billing_credits"))) {
    return NextResponse.json({ error: "credits_off", message: "Billing credits are switched off." }, { status: 409 })
  }
  const currentUser = await getCurrentUser(request)
  if (!currentUser || !hasResolvableAuditUserId(currentUser.id)) {
    return NextResponse.json({ error: "no_user", message: "Could not resolve user for audit." }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as { month?: unknown; invoiceKey?: unknown } | null
  const month = typeof body?.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(body.month) ? body.month : null
  const invoiceKey = typeof body?.invoiceKey === "string" ? body.invoiceKey.trim() : ""
  if (!month || !isCreditInvoiceKey(invoiceKey)) {
    return NextResponse.json({ error: "bad_request", message: "month (YYYY-MM) and a credit invoiceKey are required." }, { status: 400 })
  }

  const db = getDb()
  const credit = (await loadCreditRecordsForMonth(db, month)).find((c) => c.invoice_key === invoiceKey)
  if (!credit) return NextResponse.json({ error: "not_found", message: "No such credit note this month." }, { status: 404 })

  const byName = currentUser.name ?? currentUser.email ?? String(currentUser.id)
  const storeLines = await isMarkerApplied(APPROVED_LINES_MARKER)
  try {
    const result = await db.transaction(async (tx) => {
      const approved = await setFinanceBillingRecordApproved(
        {
          invoiceKey,
          approvedBy: currentUser.id,
          approvedByName: byName,
          approvedAmountCents: toCents(credit.total),
          approvedLinesHash: hashBilledLineSet(toBilledLineSnapshots(credit.line_items)),
          ...(storeLines ? { approvedLines: credit.line_items } : {}),
        },
        tx,
      )
      await writeStatusChangeEdit(
        { finance_billing_records_id: credit.id, field_name: "approved_at", old_value: null, new_value: String(approved.record.approved_at ?? "") },
        { editedBy: currentUser.id, editedByName: byName, recordType: "status_change" },
        tx,
      )
      return approved.record
    })
    return NextResponse.json({ ok: true, record: result })
  } catch (error) {
    if (error instanceof FinanceBillingWriteError && (error.code === "ALREADY_APPROVED" || error.code === "ALREADY_EXPORTED")) {
      return NextResponse.json({ error: error.code.toLowerCase(), message: error.message }, { status: 409 })
    }
    // Q858-869: one transaction, so nothing saved; plain words and a reference.
    return apiErrorResponse(request, error, { action: "Approve credit note", user: gate.session?.user ?? null })
  }
}

export const POST = withAdminAudit(handlePOST)
