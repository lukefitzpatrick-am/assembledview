/**
 * C-403 option A through `loadAccountsPack`. Switch `billing_send_approved_lines`
 * off: the pack is as before and `approved_lines` is never read. On: approved
 * rows go at the approved amount with their stored lines, a drifted row with no
 * stored lines is listed for re-approval, and the S14 hold checks the amount sent.
 * Run with --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

function scheduleMonth(monthYear: string, total: number) {
  const money = (n: number) => "$" + n.toFixed(2)
  return {
    monthYear,
    mediaTotal: money(total),
    feeTotal: "$0.00",
    totalAmount: money(total),
    adservingTechFees: "$0.00",
    production: "$0.00",
    lineItems: { search: [{ id: "X1", header1: "Google", monthlyAmounts: { [monthYear]: total }, totalAmount: total }] },
  }
}
const version = (id: number, mba: string, may: number) => ({
  id,
  mba_number: mba,
  campaign_status: "booked",
  campaign_start_date: "2026-05-01",
  campaign_end_date: "2026-05-31",
  billingSchedule: [scheduleMonth("May 2026", may)],
  deliverySchedule: [scheduleMonth("May 2026", may)],
})
const mediaLine = (amount: number) => ({
  id: 0,
  finance_billing_records_id: 0,
  item_code: "G.Search",
  line_type: "media",
  media_type: "search",
  description: "Google",
  publisher_name: "Google",
  amount,
  client_pays_media: false,
  sort_order: 0,
})
const record = (key: string, mba: string, id: number, versionId: number, total: number, approved: number, drift: boolean) => ({
  invoice_key: key,
  persisted_record_id: id,
  billing_type: "media",
  billing_month: "2026-05",
  clients_id: 1,
  client_name: "Acme",
  mba_number: mba,
  campaign_name: "Winter",
  status: "booked",
  approved_at: "2026-05-28T00:00:00Z",
  approved_amount: approved,
  approved_drift: drift,
  exported_at: null,
  media_plan_version_id: versionId,
  total,
  line_items: [mediaLine(total)],
})

// AC-001: approved $1,000 (lines stored), plan now $1,500, which is above its $1,000 plan.
// AC-002: approved $400 before 0126 (no stored lines), plan now $450: re-approve.
const records = [
  record("media:AC-001:2026-05", "AC-001", 11, 101, 1500, 1000, true),
  record("media:AC-002:2026-05", "AC-002", 12, 102, 450, 400, true),
]
const versions = [version(101, "AC-001", 1000), version(102, "AC-002", 450)]

const on = { lines: false, hold: false }
let linesRead = 0

if (typeof mock.module === "function") {
  const realDb = await import("@/db/schema")
  await mock.module("@/lib/finance/loadComposedBillingMonth", {
    namedExports: { loadComposedBillingRecordsForMonth: async () => ({ ok: true, records, versions }) },
  })
  await mock.module("@/lib/features/server", {
    namedExports: {
      isFeatureOn: async (key: string) =>
        (key === "billing_send_approved_lines" && on.lines) || (key === "billing_above_plan_hold" && on.hold),
    },
  })
  await mock.module("@/db", {
    namedExports: {
      schema: realDb,
      getDb: () => ({
        select: () => ({ from: async () => [{ clientId: 1, legalbusinessname: "Acme Pty Ltd", id: 1 }] }),
        execute: async (q: unknown) => {
          const text = JSON.stringify(q)
          if (text.includes("SELECT r.id, x.invoice_number")) return []
          if (text.includes("approved_lines")) {
            linesRead++
            return [
              { id: 11, approved_lines: [mediaLine(1000)] },
              { id: 12, approved_lines: null },
            ]
          }
          if (text.includes("billing_above_plan_reasons")) return []
          return []
        },
      }),
    },
  })
}

const { loadAccountsPack } = await import("../loadAccountsPack")

test("switch off: the plan's amount now goes and approved_lines is not read", { skip }, async () => {
  on.lines = false
  on.hold = false
  linesRead = 0
  const out = await loadAccountsPack("2026-05")
  assert.ok(!("ok" in out))
  assert.deepEqual(out.rows.map((r) => [r.invoiceKey, r.total]), [
    ["media:AC-001:2026-05", 1500],
    ["media:AC-002:2026-05", 450],
  ])
  assert.deepEqual(out.reapprove, [])
  assert.equal(linesRead, 0)
})

test("switch on: stored lines at the approved amount go; drifted with no stored lines is listed", { skip }, async () => {
  on.lines = true
  on.hold = false
  const out = await loadAccountsPack("2026-05")
  assert.ok(!("ok" in out))
  assert.deepEqual(out.rows.map((r) => [r.invoiceKey, r.total]), [["media:AC-001:2026-05", 1000]])
  assert.deepEqual(out.records.map((r) => [r.invoice_key, r.total, r.line_items.map((l) => l.amount)]), [
    ["media:AC-001:2026-05", 1000, [1000]],
  ])
  assert.deepEqual(out.reapprove.map((r) => [r.invoiceKey, r.reason]), [["media:AC-002:2026-05", "changed_no_stored_lines"]])
})

test("with the hold on, the above-plan check runs against the amount sent", { skip }, async () => {
  on.lines = true
  on.hold = true
  const out = await loadAccountsPack("2026-05")
  assert.ok(!("ok" in out))
  // $1,000 sent against a $1,000 plan is not above plan; the $1,500 plan now would have been held.
  assert.deepEqual(out.held, [])
  assert.deepEqual(out.rows.map((r) => r.invoiceKey), ["media:AC-001:2026-05"])
  on.lines = false
  const off = await loadAccountsPack("2026-05")
  assert.ok(!("ok" in off))
  assert.deepEqual(off.held.map((h) => h.invoiceKey), ["media:AC-001:2026-05"])
})
