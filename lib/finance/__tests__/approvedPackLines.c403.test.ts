/**
 * C-403 option A: Send to accounts sends the approved amount with the lines
 * stored at approval. A record with no stored lines whose plan changed is
 * left out for re-approval. The line sum always equals the amount sent.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { applyApprovedLines, parseApprovedLines } from "../approvedPackLines"
import { buildInvoiceLinesCsv } from "../invoiceLinesCsv"
import type { AccountsPackRow } from "../sendToAccounts"
import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"

const line = (item_code: string, amount: number, line_type: BillingLineItem["line_type"] = "media"): BillingLineItem => ({
  id: 0,
  finance_billing_records_id: 0,
  item_code,
  line_type,
  media_type: line_type === "media" ? "search" : null,
  description: line_type === "media" ? "Google" : "Assembled Fee",
  publisher_name: line_type === "media" ? "Google" : null,
  amount,
  client_pays_media: false,
  sort_order: 0,
  schedule_line_item_id: line_type === "media" ? `L-${item_code}` : null,
})

function record(key: string, id: number, over: Partial<BillingRecord>): BillingRecord {
  return {
    id,
    billing_type: "media",
    clients_id: 1,
    client_name: "Acme",
    mba_number: key,
    campaign_name: "Winter",
    po_number: null,
    billing_month: "2026-05",
    invoice_date: null,
    payment_days: 30,
    payment_terms: "Net 30 days",
    status: "booked",
    line_items: [],
    total: 0,
    has_pending_edits: false,
    source_billing_schedule_id: null,
    persisted_record_id: id,
    invoice_key: `media:${key}`,
    approved_at: "2026-05-28T00:00:00Z",
    ...over,
  }
}

const row = (r: BillingRecord): AccountsPackRow => ({
  invoiceKey: r.invoice_key!,
  persistedId: r.persisted_record_id!,
  clientsId: 1,
  clientName: "Acme",
  mbaNumber: r.mba_number!,
  campaignName: "Winter",
  billingType: "media",
  status: "booked",
  billingMonth: "2026-05",
  total: r.total,
  blockers: [],
})

// Approved at $1,100 (1,000 media + 100 fee); the plan rose to $1,650 since.
const approvedLines = [line("G.Search", 1000), line("Service", 100, "service")]
const drifted = record("AC-1", 11, {
  total: 1650,
  line_items: [line("G.Search", 1500), line("Service", 150, "service")],
  approved_amount: 1100,
  approved_drift: true,
})
// Approved before 0126 (no stored lines), plan changed: re-approve.
const driftedOld = record("AC-2", 12, { total: 900, line_items: [line("G.Search", 900)], approved_amount: 800, approved_drift: true })
// Approved before 0126, plan unchanged: today's lines are the approved lines.
const unchangedOld = record("AC-3", 13, { total: 500, line_items: [line("G.Search", 500)], approved_amount: 500, approved_drift: false })

test("stored lines and the approved amount are sent, not the plan now", () => {
  const out = applyApprovedLines({
    rows: [row(drifted)],
    records: [drifted],
    storedById: new Map([[11, approvedLines]]),
  })
  assert.deepEqual(out.reapprove, [])
  assert.deepEqual(out.rows.map((r) => r.total), [1100])
  assert.deepEqual(out.records[0]!.line_items, approvedLines)
  assert.equal(out.records[0]!.total, 1100)
})

test("drifted with no stored lines is held for re-approval; unchanged goes with today's lines", () => {
  const out = applyApprovedLines({
    rows: [row(driftedOld), row(unchangedOld)],
    records: [driftedOld, unchangedOld],
    storedById: new Map([[12, null]]),
  })
  assert.deepEqual(out.rows.map((r) => [r.invoiceKey, r.total]), [["media:AC-3", 500]])
  assert.deepEqual(
    out.reapprove.map((r) => [r.invoiceKey, r.reason, r.approvedTotal, r.total]),
    [["media:AC-2", "changed_no_stored_lines", 800, 900]],
  )
})

test("the line sum equals the amount sent, and the CSV total agrees; a mismatch is held", () => {
  const mismatch = record("AC-4", 14, { total: 1000, line_items: [line("G.Search", 1000)], approved_amount: 999.99 })
  const noAmount = record("AC-5", 15, { total: 10, line_items: [line("G.Search", 10)], approved_amount: null })
  const out = applyApprovedLines({
    rows: [row(drifted), row(mismatch), row(noAmount)],
    records: [drifted, mismatch, noAmount],
    storedById: new Map([[11, JSON.stringify(approvedLines)]]),
  })
  assert.deepEqual(
    out.reapprove.map((r) => [r.invoiceKey, r.reason]),
    [
      ["media:AC-4", "lines_not_amount"],
      ["media:AC-5", "no_approved_amount"],
    ],
  )
  const sent = out.records.filter((r) => out.rows.some((x) => x.invoiceKey === r.invoice_key))
  for (const r of sent) {
    const sumCents = Math.round(r.line_items.reduce((s, l) => s + l.amount, 0) * 100)
    assert.equal(sumCents, Math.round(out.rows.find((x) => x.invoiceKey === r.invoice_key)!.total * 100))
  }
  const csv = buildInvoiceLinesCsv(sent)
  assert.match(csv, /"Total",1100\.00$/m)
})

test("parseApprovedLines rejects anything that is not a line array", () => {
  assert.equal(parseApprovedLines(null), null)
  assert.equal(parseApprovedLines("not json"), null)
  assert.equal(parseApprovedLines({ amount: 1 }), null)
  assert.equal(parseApprovedLines([{ item_code: "X" }]), null)
  assert.deepEqual(parseApprovedLines([]), [])
})
