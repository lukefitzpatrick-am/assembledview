/**
 * C-403 option A (switch `billing_send_approved_lines`, needs migration 0126):
 * Send to accounts sends what was approved. An approved record goes out at
 * `approved_amount_cents` with the lines stored at approval
 * (`finance_billing_records.approved_lines`), so the pack row, the CSV and
 * the workbook all read the approved figure.
 *
 * A record approved before 0126 has no stored lines. Its current lines go
 * when the plan has not changed since approval (no `approved_drift`, so they
 * are the approved lines); otherwise it is left out for re-approval. A record
 * whose lines do not add up to the amount sent is left out too, so the line
 * sum always equals the amount sent.
 */
import type { AccountsPackRow } from "@/lib/finance/sendToAccounts"
import { toCents, toCentsOrNull } from "@/lib/money"
import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"

export const APPROVED_LINES_MARKER = "0126_finance_billing_approved_lines"

export type PackReapproveReason = "changed_no_stored_lines" | "no_approved_amount" | "lines_not_amount"

/** An approved record left out of the pack until it is approved again. */
export type PackReapprove = Pick<AccountsPackRow, "invoiceKey" | "clientName" | "mbaNumber" | "total"> & {
  approvedTotal: number | null
  reason: PackReapproveReason
}

export const PACK_REAPPROVE_LABEL: Record<PackReapproveReason, string> = {
  changed_no_stored_lines: "plan changed since approval, approved lines not stored",
  no_approved_amount: "no approved amount stored",
  lines_not_amount: "approved lines do not add up to the approved amount",
}

/** The stored jsonb array, or null when it is missing or not a line array. */
export function parseApprovedLines(raw: unknown): BillingLineItem[] | null {
  let value = raw
  if (typeof value === "string") {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!Array.isArray(value)) return null
  const ok = value.every(
    (l) => l != null && typeof l === "object" && Number.isFinite(Number((l as { amount?: unknown }).amount)),
  )
  return ok ? (value as BillingLineItem[]) : null
}

function lineSumCents(lines: BillingLineItem[]): number {
  return toCents(lines.reduce((s, l) => s + Number(l.amount || 0), 0))
}

export function applyApprovedLines(input: {
  rows: AccountsPackRow[]
  records: BillingRecord[]
  /** `finance_billing_records.id` -> raw `approved_lines`. */
  storedById: ReadonlyMap<number, unknown>
}): { rows: AccountsPackRow[]; records: BillingRecord[]; reapprove: PackReapprove[] } {
  const recordByKey = new Map(input.records.map((r) => [String(r.invoice_key ?? "").trim(), r]))
  const sent = new Map<string, BillingRecord>()
  const rows: AccountsPackRow[] = []
  const reapprove: PackReapprove[] = []
  for (const row of input.rows) {
    const record = recordByKey.get(row.invoiceKey)
    if (!record) continue
    const approvedCents = toCentsOrNull(record.approved_amount)
    const lines =
      parseApprovedLines(input.storedById.get(row.persistedId)) ??
      (record.approved_drift ? null : (record.line_items ?? []))
    const leave = (reason: PackReapproveReason) =>
      reapprove.push({
        invoiceKey: row.invoiceKey,
        clientName: row.clientName,
        mbaNumber: row.mbaNumber,
        total: row.total,
        approvedTotal: approvedCents == null ? null : approvedCents / 100,
        reason,
      })
    if (approvedCents == null) {
      leave("no_approved_amount")
      continue
    }
    if (lines == null) {
      leave("changed_no_stored_lines")
      continue
    }
    if (lineSumCents(lines) !== approvedCents) {
      leave("lines_not_amount")
      continue
    }
    const total = approvedCents / 100
    rows.push({ ...row, total })
    sent.set(row.invoiceKey, { ...record, line_items: lines, total })
  }
  return {
    rows,
    records: input.records.map((r) => sent.get(String(r.invoice_key ?? "").trim()) ?? r),
    reapprove,
  }
}
