import "server-only"

import { sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { applyApprovedLines, type PackReapprove } from "@/lib/finance/approvedPackLines"
import {
  enrichFinanceExcelClientMetaFromApiRow,
  type FinanceExcelClientMeta,
} from "@/lib/finance/excelFinanceExport"
import type { AbovePlanHold } from "@/lib/finance/abovePlan"
import { splitAbovePlanHolds } from "@/lib/finance/abovePlanHold.server"
import { loadCreditRecordsForMonth } from "@/lib/finance/credits"
import { loadComposedBillingRecordsForMonth } from "@/lib/finance/loadComposedBillingMonth"
import { leaveOutRowsInXero } from "@/lib/finance/packInXero.server"
import { isFeatureOn } from "@/lib/features/server"
import {
  packRowsFromBillingRecords,
  type AccountsPackRow,
  type PackInXero,
} from "@/lib/finance/sendToAccounts"
import type { BillingRecord } from "@/lib/types/financeBilling"
import { rowsOf } from "@/lib/xero/dbRows"

export type LoadedAccountsPack = {
  rows: AccountsPackRow[]
  /** S14: media rows above plan with no reason covering them. Never in `rows`. */
  held: AbovePlanHold[]
  /** C-402: approved rows already matched to a live Xero invoice. Never in `rows`. */
  inXero: PackInXero[]
  /** C-403: approved rows that must be approved again before they can go. Never in `rows`. */
  reapprove: PackReapprove[]
  /** S11 (switch `billing_credits`): credit notes raised this month, not yet approved. Never in `rows`. */
  creditsToApprove: BillingRecord[]
  records: BillingRecord[]
  metaByClientId: Map<number, FinanceExcelClientMeta>
}

export async function loadAccountsPack(
  month: string
): Promise<LoadedAccountsPack | { ok: false; status: number; error: string }> {
  const db = getDb()
  const [loaded, clientRows, linkRows] = await Promise.all([
    loadComposedBillingRecordsForMonth({ monthStr: month }),
    db.select().from(schema.clients),
    db
      .select({ clientId: schema.xeroContactLinks.clientId })
      .from(schema.xeroContactLinks),
  ])
  if (!loaded.ok) {
    return { ok: false, status: loaded.status, error: loaded.error }
  }
  // S11: credit notes are their own records, never derived from a schedule. Approved ones go like any record.
  const credits = (await isFeatureOn("billing_credits")) ? await loadCreditRecordsForMonth(db, month) : []
  const records = [...loaded.records, ...credits]

  const metaByClientId = new Map<number, FinanceExcelClientMeta>()
  const legalNameByClientId = new Map<number, string>()
  for (const row of clientRows) {
    const enriched = enrichFinanceExcelClientMetaFromApiRow(row as Record<string, unknown>)
    if (enriched.clientId == null) continue
    metaByClientId.set(enriched.clientId, enriched.meta)
    const raw = row as { legalbusinessname?: string | null }
    legalNameByClientId.set(enriched.clientId, (raw.legalbusinessname ?? "").trim())
  }

  const linkedClientIds = new Set<number>()
  for (const link of linkRows) {
    if (link.clientId != null) linkedClientIds.add(Number(link.clientId))
  }

  const { rows: xeroRows, inXero } = await leaveOutRowsInXero(
    db,
    packRowsFromBillingRecords(records, month, { linkedClientIds, legalNameByClientId }),
  )
  // C-403: send the approved amount and the lines stored at approval.
  const approved = (await isFeatureOn("billing_send_approved_lines"))
    ? applyApprovedLines({
        rows: xeroRows,
        records,
        storedById: await loadApprovedLines(db, xeroRows),
      })
    : { rows: xeroRows, records, reapprove: [] }
  const packRows = approved.rows
  // S14: the one choke point to Xero. Preview and send both read the pack from here.
  // The hold reads the amount sent (`row.total`).
  const { rows, held } = (await isFeatureOn("billing_above_plan_hold"))
    ? await splitAbovePlanHolds(db, {
        rows: packRows,
        records: approved.records,
        versions: loaded.versions,
        attributeByClientMonth: await isFeatureOn("billed_xero_by_client_month"),
      })
    : { rows: packRows, held: [] }
  const keys = new Set(rows.map((row) => row.invoiceKey))
  return {
    rows,
    held,
    inXero,
    reapprove: approved.reapprove,
    creditsToApprove: credits.filter((c) => !c.approved_at && !c.exported_at),
    records: approved.records.filter((record) => keys.has(record.invoice_key?.trim() ?? "")),
    metaByClientId,
  }
}

/** Only with `billing_send_approved_lines` on, which needs marker 0126 (the column exists). */
async function loadApprovedLines(
  db: ReturnType<typeof getDb>,
  rows: AccountsPackRow[],
): Promise<Map<number, unknown>> {
  if (rows.length === 0) return new Map()
  const stored = rowsOf<{ id: string | number; approved_lines: unknown }>(
    await db.execute(sql`
      SELECT id, approved_lines FROM finance_billing_records
      WHERE id IN (${sql.join(rows.map((row) => sql`${row.persistedId}`), sql`, `)})`),
  )
  return new Map(stored.map((r) => [Number(r.id), r.approved_lines]))
}
