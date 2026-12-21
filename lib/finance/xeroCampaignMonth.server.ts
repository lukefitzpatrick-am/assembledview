/**
 * Loads the Xero check by campaign and month (`xeroCampaignMonth.ts`) from
 * finance_billing_records and xero_ar_invoices. Read only. Shared by the weekly
 * email and Finance > Bill > In Xero.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { resolveInvoiceClients } from "@/lib/finance/invoices/resolveInvoiceClient"
import { loadMbaMasters, loadScopeOfWorkRefs } from "@/lib/xero/applyMatchMba"
import { arNotCreditNoteSql } from "@/lib/xero/creditNotes"
import { rowsOf } from "@/lib/xero/dbRows"
import { matchMbaAgainstMasters } from "@/lib/xero/matchMba"
import { coerceDollars, dollarsToCents } from "@/lib/xero/money"

import { buildCampaignMonths, XERO_CHECK_FROM_MONTH, type CampaignMonth, type CmInvoice, type CmRecord } from "./xeroCampaignMonth"

export type XeroCheckData = {
  months: CampaignMonth[]
  clientNames: Map<number, string>
}

function text(value: unknown): string | null {
  if (value == null) return null
  const s = String(value).trim()
  return s.length > 0 ? s : null
}

function intOrNull(value: unknown): number | null {
  if (value == null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

export async function loadXeroCheck(todayYmd: string): Promise<XeroCheckData> {
  const db = getDb()
  const from = `${XERO_CHECK_FROM_MONTH}-01`
  const [masters, scopes, recordRows, invoiceRows, clientRows] = await Promise.all([
    loadMbaMasters(),
    loadScopeOfWorkRefs(),
    db.execute(sql`
      SELECT id, invoice_key, clients_id, mba_number, billing_month,
             approved_amount_cents, billed_amount_cents, total,
             matched_by, matched_xero_invoice_id, xero_match_resolution
      FROM finance_billing_records
      WHERE invoice_key IS NOT NULL
        AND invoice_key NOT LIKE 'xero:%'
        AND lower(invoice_key) NOT LIKE 'credit:%'
        AND billing_month >= ${XERO_CHECK_FROM_MONTH}
      ORDER BY invoice_key
    `),
    db.execute(sql`
      SELECT i.xero_invoice_id, i.invoice_number, i.status, i.issue_date::text AS issue_date,
             i.reference_raw, i.sub_total, i.xero_contact_id, c.name AS contact_name
      FROM xero_ar_invoices i
      LEFT JOIN xero_contacts c ON c.xero_contact_id = i.xero_contact_id
      WHERE upper(btrim(i.status)) IN ('DRAFT', 'SUBMITTED', 'AUTHORISED', 'PAID')
        AND ${sql.raw(arNotCreditNoteSql("i"))}
        AND i.issue_date >= ${from}::date
      ORDER BY i.issue_date, i.invoice_number, i.xero_invoice_id
    `),
    db.execute(sql`SELECT id, mp_client_name FROM clients`),
  ])

  const records: CmRecord[] = rowsOf<Record<string, unknown>>(recordRows).map((r) => ({
    id: intOrNull(r.id) ?? undefined,
    invoiceKey: String(r.invoice_key),
    clientId: intOrNull(r.clients_id),
    mbaNumber: text(r.mba_number),
    billingMonth: text(r.billing_month),
    approvedAmountCents: intOrNull(r.approved_amount_cents),
    scheduleMonthCents: r.total == null ? null : dollarsToCents(coerceDollars(r.total)),
    legacyBilledCents: intOrNull(r.billed_amount_cents),
    resolution: text(r.xero_match_resolution),
    matchedBy: text(r.matched_by),
    matchedXeroInvoiceId: text(r.matched_xero_invoice_id),
  }))

  const invoiceSource = rowsOf<Record<string, unknown>>(invoiceRows).flatMap((r) => {
    const xeroInvoiceId = text(r.xero_invoice_id)
    if (!xeroInvoiceId) return []
    const hit = matchMbaAgainstMasters(text(r.reference_raw) ?? "", masters, scopes)
    return [{ r, xeroInvoiceId, campaign: hit.matched ? (hit.kind === "mba" ? hit.mba_number : hit.scope_id) : null }]
  })
  // Strict: a stored contact link, an alias or the MBA's client. A loose name match must not send one client's invoice to another's owner.
  const resolved = await resolveInvoiceClients(
    invoiceSource.map(({ r, campaign }) => ({ contactName: text(r.contact_name), xeroContactId: text(r.xero_contact_id), mbaNumber: campaign })),
    { mode: "strict" },
  )
  const invoices: CmInvoice[] = invoiceSource.map(({ r, xeroInvoiceId, campaign }, i) => ({
    xeroInvoiceId,
    invoiceNumber: text(r.invoice_number),
    status: text(r.status) ?? "",
    issueDate: text(r.issue_date),
    subTotalCents: dollarsToCents(coerceDollars(r.sub_total)),
    campaign,
    clientId: resolved[i]?.clientId ?? null,
    contactName: text(r.contact_name),
  }))

  const clientNames = new Map<number, string>()
  for (const r of rowsOf<{ id: number | string; mp_client_name: string | null }>(clientRows)) {
    if (r.mp_client_name) clientNames.set(Number(r.id), r.mp_client_name)
  }

  return { months: buildCampaignMonths({ records, invoices, todayYmd }), clientNames }
}
