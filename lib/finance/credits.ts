/**
 * S11 (switch `billing_credits`, off): money owed back to a client is a credit
 * note, its own finance record (decision B). A publish that chooses "Adjust
 * with a credit" writes one credit record for the MBA, dated the month it is
 * raised (Melbourne), with one negative line per plan line, component and
 * invoiced month it corrects. The plan schedules stay non-negative.
 *
 * A finance admin approves it on Send to accounts; Send to accounts lists it
 * for accounts to key as a credit note in Xero. The app never writes to Xero.
 * Ex-GST, like every figure in the app: Xero adds GST as on the invoice it
 * corrects. An approved credit counts against the above-plan hold in the same
 * send (S14 Q2). A credit invoices no plan month, so it locks none.
 *
 * Key: `credit:{MBA}:{raised month}:v{version}`, one per publish. No migration:
 * `billing_type` and line `amount` take any value.
 */
import { sql, type SQL } from "drizzle-orm"

import { schema, type getDb } from "@/db"
import type { CreditLine } from "@/lib/finance/billedMonths/billedMonths"
import { resolveBillingState } from "@/lib/finance/billingLifecycle"
import { monthShort } from "@/lib/finance/revisions/panelModel"
import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"
import { rowsOf } from "@/lib/xero/dbRows"
import { fromCents } from "@/lib/money"

const CREDIT_KEY_PREFIX = "credit:"

function creditInvoiceKey(mbaNumber: string, raisedMonth: string, versionNumber: number): string {
  return `${CREDIT_KEY_PREFIX}${mbaNumber.trim()}:${raisedMonth}:v${versionNumber}`
}

export function isCreditInvoiceKey(key: string | null | undefined): boolean {
  return String(key ?? "").trim().toLowerCase().startsWith(CREDIT_KEY_PREFIX)
}

/** What each credited line is called on the credit note. */
export type CreditLineLabel = { mediaType: string; description: string }

/** Writes the credit record and its lines (inside the publish transaction). Returns its key, or null when nothing is owed. */
export async function writeCreditRecord(
  tx: Pick<ReturnType<typeof getDb>, "insert">,
  input: {
    mbaNumber: string
    versionNumber: number
    raisedMonth: string
    clientsId: number | null
    clientName: string | null
    campaignName: string | null
    credits: readonly CreditLine[]
    labels: ReadonlyMap<string, CreditLineLabel>
  },
): Promise<string | null> {
  const lines = input.credits.filter((c) => c.cents > 0)
  if (lines.length === 0) return null
  const invoiceKey = creditInvoiceKey(input.mbaNumber, input.raisedMonth, input.versionNumber)
  const totalCents = lines.reduce((s, c) => s + c.cents, 0)
  const corrected = [...new Set(lines.map((c) => c.month))].sort()
  const [record] = await tx
    .insert(schema.financeBillingRecords)
    .values({
      invoiceKey,
      billingType: "credit",
      mbaNumber: input.mbaNumber.trim(),
      clientsId: input.clientsId,
      clientName: input.clientName,
      campaignName: input.campaignName,
      billingMonth: input.raisedMonth,
      status: "booked",
      total: (-totalCents / 100).toFixed(2),
      notes: `Credit note for ${input.mbaNumber.trim()} version ${input.versionNumber}: corrects the ${corrected
        .map((m) => `${monthShort(m)} invoice (media:${input.mbaNumber.trim()}:${m})`)
        .join(", ")}.`,
    })
    .returning({ id: schema.financeBillingRecords.id })
  await tx.insert(schema.financeBillingLineItems).values(
    lines.map((c, i) => {
      const label = input.labels.get(c.lineItemId)
      return {
        financeBillingRecordsId: record!.id,
        itemCode: "Credit note",
        lineType: c.component,
        mediaType: label?.mediaType ?? null,
        description: `Credit against ${monthShort(c.month)} invoice media:${input.mbaNumber.trim()}:${c.month}: ${c.component === "fee" ? "fee, " : ""}${label?.description || c.lineItemId}`,
        amount: fromCents(-c.cents).toFixed(2),
        clientPaysMedia: false,
        sortOrder: i,
        lineItemId: c.lineItemId,
        mediaPlanVersionNumber: input.versionNumber,
      }
    }),
  )
  return invoiceKey
}

type Row = Record<string, unknown>
const str = (v: unknown) => (v == null ? null : String(v))
const num = (v: unknown) => (v == null || v === "" ? null : Number(v))

/** Credit records raised in `month`, as billing records (lines included) for Send to accounts. */
export async function loadCreditRecordsForMonth(
  exec: { execute: (q: SQL) => Promise<unknown> },
  month: string,
): Promise<BillingRecord[]> {
  const records = rowsOf<Row>(
    await exec.execute(sql`
      SELECT id, invoice_key, clients_id, client_name, mba_number, campaign_name, billing_month, total,
             notes, approved_at, approved_amount_cents, approved_lines_hash, exported_at, exported_by,
             export_blob_path
      FROM finance_billing_records
      WHERE lower(invoice_key) LIKE ${`${CREDIT_KEY_PREFIX}%`} AND billing_month = ${month}
      ORDER BY id`),
  )
  if (records.length === 0) return []
  const lines = rowsOf<Row>(
    await exec.execute(sql`
      SELECT id, finance_billing_records_id, item_code, line_type, media_type, description, amount,
             sort_order, line_item_id
      FROM finance_billing_line_items
      WHERE finance_billing_records_id IN (${sql.join(records.map((r) => sql`${Number(r.id)}`), sql`, `)})
      ORDER BY finance_billing_records_id, sort_order, id`),
  )
  return records.map((r) => {
    const id = Number(r.id)
    const approvedAt = str(r.approved_at)
    const exportedAt = str(r.exported_at)
    const lineItems: BillingLineItem[] = lines
      .filter((l) => Number(l.finance_billing_records_id) === id)
      .map((l) => ({
        id: Number(l.id),
        finance_billing_records_id: id,
        item_code: String(l.item_code ?? "Credit note"),
        line_type: l.line_type === "fee" ? "fee" : "media",
        media_type: str(l.media_type),
        description: str(l.description),
        publisher_name: null,
        amount: Number(l.amount) || 0,
        client_pays_media: false,
        sort_order: Number(l.sort_order) || 0,
        schedule_line_item_id: str(l.line_item_id),
      }))
    const approvedCents = num(r.approved_amount_cents)
    const resolved = resolveBillingState({ approvedAt, exportedAt, exportedBy: num(r.exported_by), xero: null })
    return {
      id,
      billing_type: "credit",
      clients_id: Number(r.clients_id) || 0,
      client_name: String(r.client_name ?? ""),
      mba_number: str(r.mba_number),
      campaign_name: str(r.campaign_name),
      po_number: null,
      billing_month: String(r.billing_month),
      invoice_date: null,
      payment_days: 0,
      payment_terms: "",
      status: approvedAt ? "approved" : "booked",
      line_items: lineItems,
      total: Number(r.total) || 0,
      has_pending_edits: false,
      source_billing_schedule_id: null,
      persisted_record_id: id,
      invoice_key: str(r.invoice_key),
      notes: str(r.notes),
      approved_at: approvedAt,
      approved_amount: approvedCents == null ? null : approvedCents / 100,
      approved_lines_hash: str(r.approved_lines_hash),
      approved_drift: false,
      exported_at: exportedAt,
      exported_by: num(r.exported_by),
      export_blob_path: str(r.export_blob_path),
      state: resolved.state,
      state_reason: resolved.reason,
    } satisfies BillingRecord
  })
}
