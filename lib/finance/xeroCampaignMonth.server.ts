/**
 * Loads the Xero check by campaign and month (`xeroCampaignMonth.ts`) from
 * finance_billing_records and xero_ar_invoices. Read only. Shared by the weekly
 * email and Finance > Bill > In Xero.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { explainedGapOf } from "@/lib/data/writeFinance"
import { resolveInvoiceClients } from "@/lib/finance/invoices/resolveInvoiceClient"
import { loadMbaMasters, loadScopeOfWorkRefs } from "@/lib/xero/applyMatchMba"
import { arNotCreditNoteSql } from "@/lib/xero/creditNotes"
import { rowsOf } from "@/lib/xero/dbRows"
import { matchMbaAgainstMasters } from "@/lib/xero/matchMba"
import { coerceDollars, dollarsToCents } from "@/lib/xero/money"

import { loadLastNightlySyncAt, loadLastPulledAt } from "@/lib/finance/sections/draftMatchQuery"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { xeroArInvoiceViewUrl } from "@/lib/xero/invoiceUrl"

import {
  buildCampaignMonths,
  canAdoptXeroFigure,
  checkStatus,
  expectedCents,
  XERO_CHECK_FROM_MONTH,
  type CampaignMonth,
  type CmInvoice,
  type CmRecord,
  type InXeroPayload,
} from "./xeroCampaignMonth"

export type XeroCheckData = {
  months: CampaignMonth[]
  records: CmRecord[]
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
  const [masters, scopes, recordRows, invoiceRows, clientRows, explainedRows] = await Promise.all([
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
        AND (
          i.issue_date >= ${from}::date
          -- A hand link counts wherever the invoice's date falls.
          OR i.xero_invoice_id IN (
            SELECT matched_xero_invoice_id FROM finance_billing_records
            WHERE matched_by = 'manual' AND billing_month >= ${XERO_CHECK_FROM_MONTH}
          )
        )
      ORDER BY i.issue_date, i.invoice_number, i.xero_invoice_id
    `),
    db.execute(sql`SELECT id, mp_client_name FROM clients`),
    db.execute(sql`
      SELECT DISTINCT ON (finance_billing_records_id) finance_billing_records_id AS id, new_value
      FROM finance_edits
      WHERE field_name = 'xero_match_resolution' AND new_value LIKE 'explained at gap %'
      ORDER BY finance_billing_records_id, id DESC
    `),
  ])
  const explainedGap = new Map(
    rowsOf<{ id: unknown; new_value: string | null }>(explainedRows).map((r) => [Number(r.id), explainedGapOf(r.new_value)]),
  )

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
    explainedGapCents: explainedGap.get(Number(r.id)) ?? null,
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

  return { months: buildCampaignMonths({ records, invoices, todayYmd }), records, clientNames }
}

/** Finance > Bill > In Xero (Q876): every live invoice, one row per campaign and month. */
export async function loadInXeroPage(clientIds: number[]): Promise<InXeroPayload> {
  const [check, lastPulledAt, lastNightlySyncAt] = await Promise.all([
    loadXeroCheck(getMelbourneTodayISO()),
    loadLastPulledAt().catch(() => null),
    loadLastNightlySyncAt().catch(() => null),
  ])
  const scope = new Set(clientIds)
  const inScope = (clientId: number | null) => scope.size === 0 || (clientId != null && scope.has(clientId))
  const name = (m: CampaignMonth) =>
    (m.clientId == null ? null : check.clientNames.get(m.clientId)) ?? m.contactName ?? "No client link"
  const months = check.months.filter((m) => inScope(m.clientId))
  return {
    rows: months.map((m) => ({
      key: m.key,
      campaign: m.campaign,
      clientId: m.clientId,
      clientName: name(m),
      month: m.month,
      avCents: m.avCents,
      xeroCents: m.xeroCents,
      gapCents: m.gapCents,
      status: checkStatus(m),
      reason: m.reason,
      nextStep: m.nextStep,
      canAdopt: canAdoptXeroFigure(m),
      recordKeys: m.records.map((r) => r.invoiceKey),
      invoices: m.invoices.map((i) => ({
        xeroInvoiceId: i.xeroInvoiceId,
        invoiceNumber: i.invoiceNumber,
        status: i.status,
        issueDate: i.issueDate,
        subTotalCents: i.subTotalCents,
        xeroUrl: xeroArInvoiceViewUrl(i.xeroInvoiceId),
      })),
    })),
    candidates: check.records
      .filter((r) => inScope(r.clientId))
      .map((r) => ({ invoiceKey: r.invoiceKey, clientId: r.clientId, campaign: r.mbaNumber, month: (r.billingMonth ?? "").slice(0, 7), avCents: expectedCents(r) })),
    lastNightlySyncAt,
    lastPulledAt,
  }
}
