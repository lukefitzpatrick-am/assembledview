/**
 * C-402 (S14 Q3 A): an approved record already matched to a live Xero invoice
 * (keyed outside the app) never goes in the accounts pack, or accounts would
 * key it twice. VOIDED and DELETED invoices count as absent, as everywhere else.
 */
import "server-only"

import { sql, type SQL } from "drizzle-orm"

import type { AccountsPackRow, PackInXero } from "@/lib/finance/sendToAccounts"
import { rowsOf } from "@/lib/xero/dbRows"

export function splitPackInXero(
  rows: AccountsPackRow[],
  invoiceNumberByRecordId: ReadonlyMap<number, string>,
): { rows: AccountsPackRow[]; inXero: PackInXero[] } {
  const keep: AccountsPackRow[] = []
  const inXero: PackInXero[] = []
  for (const row of rows) {
    const number = invoiceNumberByRecordId.get(row.persistedId)
    if (number == null) keep.push(row)
    else inXero.push({ invoiceKey: row.invoiceKey, clientName: row.clientName, mbaNumber: row.mbaNumber, total: row.total, xeroInvoiceNumber: number })
  }
  return { rows: keep, inXero }
}

export async function leaveOutRowsInXero(
  exec: { execute: (q: SQL) => Promise<unknown> },
  rows: AccountsPackRow[],
): Promise<{ rows: AccountsPackRow[]; inXero: PackInXero[] }> {
  if (rows.length === 0) return { rows, inXero: [] }
  const matched = rowsOf<{ id: string | number; invoice_number: string | null }>(
    await exec.execute(sql`
      SELECT r.id, x.invoice_number
      FROM finance_billing_records r
      JOIN xero_ar_invoices x ON x.xero_invoice_id = btrim(r.matched_xero_invoice_id)
      WHERE r.id IN (${sql.join(rows.map((row) => sql`${row.persistedId}`), sql`, `)})
        AND upper(btrim(coalesce(x.status, ''))) NOT IN ('VOIDED', 'DELETED')`),
  )
  const byId = new Map(matched.map((m) => [Number(m.id), (m.invoice_number ?? "").trim()]))
  return splitPackInXero(rows, byId)
}
