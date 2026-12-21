import { NextRequest, NextResponse } from "next/server"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { normalizeDraftMatchQuery } from "@/lib/finance/sections/draftMatchQuery"
import { loadInXeroPage } from "@/lib/finance/xeroCampaignMonth.server"
import {
  FinanceBillingWriteError,
  applyXeroAmountResolution,
  markXeroCheckExplained,
  setFinanceBillingRecordXeroMatch,
} from "@/lib/data/writeFinance"
import { getDb } from "@/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/xero/dbRows"
import { coerceDollars, dollarsToCents } from "@/lib/xero/money"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const maxDuration = 60

function parseClientIds(raw: string | null): number[] {
  if (!raw?.trim()) return []
  const out: number[] = []
  for (const part of raw.split(",")) {
    const n = Number.parseInt(part.trim(), 10)
    if (Number.isFinite(n) && n > 0) out.push(n)
  }
  return [...new Set(out)]
}

export async function GET(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  try {
    const query = normalizeDraftMatchQuery({
      clients: parseClientIds(request.nextUrl.searchParams.get("clients")),
    })
    const payload = await loadInXeroPage(query.clientIds)
    return NextResponse.json(payload)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load the Xero check", saved: "read" })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "bad_request", message: "Invalid JSON body." }, { status: 400 })
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "bad_request", message: "Expected an object body." }, { status: 400 })
  }
  const raw = body as Record<string, unknown>
  const action = typeof raw.action === "string" ? raw.action : ""
  if (action !== "accept" && action !== "adopt" && action !== "dispute" && action !== "assign" && action !== "explain") {
    return NextResponse.json(
      { error: "bad_request", message: "action must be adopt, dispute, assign or explain." },
      { status: 400 }
    )
  }
  if (action === "explain") {
    // Q878: Mark explained covers every record in the campaign month, with a note.
    const keys = Array.isArray(raw.invoice_keys) ? raw.invoice_keys.filter((k): k is string => typeof k === "string") : []
    const note = typeof raw.note === "string" ? raw.note : ""
    const gapCents = typeof raw.gap_cents === "number" ? raw.gap_cents : Number.NaN
    const who = gate.session?.user
    const editedByName = String(who?.name || who?.email || "finance-admin")
    try {
      const marked = await markXeroCheckExplained({ invoiceKeys: keys, note, gapCents, editedByName })
      return NextResponse.json({ ok: true, action: "explained", marked })
    } catch (error) {
      if (error instanceof FinanceBillingWriteError) {
        return NextResponse.json({ error: error.code, message: error.message }, { status: error.code === "NOT_FOUND" ? 404 : 400 })
      }
      return apiErrorResponse(request, error, { action: "Mark the month explained", saved: "unknown" })
    }
  }
  const invoiceKey = typeof raw.invoice_key === "string" ? raw.invoice_key.trim() : ""
  const xeroInvoiceId =
    typeof raw.xero_invoice_id === "string" ? raw.xero_invoice_id.trim() : ""
  if (!invoiceKey || !xeroInvoiceId) {
    return NextResponse.json(
      { error: "bad_request", message: "invoice_key and xero_invoice_id are required." },
      { status: 400 }
    )
  }

  try {
    if (action === "assign") {
      const { record: row } = await setFinanceBillingRecordXeroMatch({
        invoiceKey,
        xeroInvoiceId,
        matchedBy: "manual",
      })
      return NextResponse.json({ ok: true, action, invoice_key: invoiceKey, xero_invoice_id: xeroInvoiceId, row })
    }
    const resolution = action === "dispute" ? "disputed" : "adopted"
    const subRow = rowsOf<{ sub_total: unknown }>(
      await getDb().execute(sql`
        SELECT sub_total
        FROM xero_ar_invoices
        WHERE xero_invoice_id = ${xeroInvoiceId}
        LIMIT 1
      `),
    )[0]
    if (!subRow) {
      return NextResponse.json(
        { error: "NOT_FOUND", message: "Xero invoice not in the local snapshot." },
        { status: 404 },
      )
    }
    const row = await applyXeroAmountResolution({
      invoiceKey,
      xeroInvoiceId,
      resolution,
      subTotalCents: dollarsToCents(coerceDollars(subRow.sub_total)),
      expectedSource: typeof raw.expected_source === "string" ? raw.expected_source : null,
      editedByName: "finance-admin",
    })
    return NextResponse.json({ ok: true, action: resolution, invoice_key: invoiceKey, xero_invoice_id: xeroInvoiceId, row })
  } catch (error) {
    if (error instanceof FinanceBillingWriteError) {
      const status = error.code === "NOT_FOUND" ? 404 : error.code === "XERO_KEY_REFUSED" ? 400 : 400
      return NextResponse.json({ error: error.code, message: error.message }, { status })
    }
    return apiErrorResponse(request, error, { action: "Save the Xero match", saved: "unknown" })
  }
}

export const POST = withAdminAudit(handlePOST)
