/**
 * Billed months at publish (S2 A): the reads. Called only with the switch on.
 */
import "server-only"

import { sql, type SQL } from "drizzle-orm"

import { isFinancePeriodsLockEnforced } from "@/lib/finance/periods/flag"
import { RECORD_XERO_STATUS_SQL } from "@/lib/finance/revisions/loadRevisionContext"
import { rowsOf } from "@/lib/xero/dbRows"

import { monthLockReasons } from "@/lib/finance/revisions/resolveMonthLocks"
import type { MonthKey } from "@/lib/finance/revisions/types"

import { invoicedMonthsFromLocks, type BillingCell, type InvoicedMonth } from "./billedMonths"

export type BilledMonthsExec = { execute: (q: SQL) => Promise<unknown> }

type BilledMonthsBaseRow = BillingCell & { source: "computed" | "override" }

export type BilledMonthsBase = {
  versionId: number
  /** `legacy_schedules.billingSchedule` of the published tip. */
  schedule: unknown
  rows: BilledMonthsBaseRow[]
}

type Rec = Record<string, unknown>
const str = (v: unknown) => (v == null ? null : String(v))

/**
 * The published tip (pointer and stamp), its billing rows, the MBA's invoiced
 * months, and every month a finance record or closed period locks (approved
 * included): a V48 carry never lands in those.
 */
export async function loadBilledMonthsBase(
  exec: BilledMonthsExec,
  args: { mbaNumber: string },
): Promise<{ base: BilledMonthsBase | null; invoiced: InvoicedMonth[]; lockedMonths: MonthKey[] }> {
  const mba = String(args.mbaNumber ?? "").trim()
  const tip = rowsOf<Rec>(
    await exec.execute(sql`
      SELECT v.id, v.legacy_schedules -> 'billingSchedule' AS schedule
      FROM media_plan_masters m
      JOIN media_plan_versions v ON v.id = m.published_version_id AND v.published_at IS NOT NULL
      WHERE lower(m.mba_number) = lower(${mba})
      LIMIT 1
    `),
  )[0]
  if (!tip) return { base: null, invoiced: [], lockedMonths: [] }

  const records = rowsOf<Rec>(
    await exec.execute(sql`
      SELECT invoice_key, mba_number, billing_month, approved_at, exported_at,
             matched_xero_invoice_id, billed, billed_at, ${RECORD_XERO_STATUS_SQL} AS xero_status
      FROM finance_billing_records
      WHERE (lower(mba_number) = lower(${mba})
         OR lower(invoice_key) LIKE ${`media:${mba.toLowerCase()}:%`})
        -- S11: a credit note invoices no plan month, so it locks none.
        AND lower(coalesce(invoice_key, '')) NOT LIKE 'credit:%'
    `),
  ).map((r) => ({
    invoiceKey: str(r.invoice_key),
    mbaNumber: str(r.mba_number),
    billingMonth: str(r.billing_month),
    approvedAt: str(r.approved_at),
    exportedAt: str(r.exported_at),
    matchedXeroInvoiceId: str(r.matched_xero_invoice_id),
    billed: r.billed === true,
    billedAt: str(r.billed_at),
    xeroStatus: str(r.xero_status),
  }))
  const enforced = isFinancePeriodsLockEnforced()
  const periods = enforced
    ? rowsOf<Rec>(await exec.execute(sql`SELECT period_month, status FROM finance_periods`)).map((p) => ({
        month: String(p.period_month),
        status: String(p.status),
      }))
    : []
  const locks = monthLockReasons({ mbaNumber: mba, records, periods, financePeriodsLockEnforced: enforced })
  const invoiced = invoicedMonthsFromLocks([...locks].map(([month, reasons]) => ({ month, reasons })))
  const lockedMonths = [...locks.keys()].sort()
  if (invoiced.length === 0) return { base: null, invoiced, lockedMonths }

  const versionId = Number(tip.id)
  const rows = rowsOf<Rec>(
    await exec.execute(sql`
      SELECT line_item_id, component, to_char(month, 'YYYY-MM') AS month, amount_cents, source
      FROM schedule_months
      WHERE version_id = ${versionId} AND basis = 'billing'
    `),
  ).map((r) => ({
    lineItemId: String(r.line_item_id ?? ""),
    component: String(r.component ?? ""),
    month: String(r.month ?? ""),
    amountCents: Number(r.amount_cents) || 0,
    source: r.source === "override" ? ("override" as const) : ("computed" as const),
  }))
  return { base: { versionId, schedule: tip.schedule ?? null, rows }, invoiced, lockedMonths }
}
