/**
 * S14 A: `loadAccountsPack` is the one choke point to Xero. Send to accounts'
 * preview and send both read it. With `billing_above_plan_hold` on, a media
 * record above plan with no covering reason is out of `rows` and `records`
 * (so out of the CSV, the workbook and the stamps) and in `held`. Off, the
 * pack is as before and nothing more is read.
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
const record = (key: string, mba: string, id: number, versionId: number, total: number, type = "media") => ({
  invoice_key: key,
  persisted_record_id: id,
  billing_type: type,
  billing_month: "2026-05",
  clients_id: 1,
  client_name: "Acme",
  mba_number: mba,
  campaign_name: "Winter",
  status: "booked",
  approved_at: "2026-05-28T00:00:00Z",
  approved_amount: total,
  approved_drift: false,
  exported_at: null,
  media_plan_version_id: versionId,
  total,
  // Approved lines that sum to the approved amount, so the record goes as approved (C-403).
  line_items: [{ id: 0, finance_billing_records_id: 0, item_code: "G.Search", line_type: "media", media_type: "search", description: "Google", publisher_name: "Google", amount: total, client_pays_media: false, sort_order: 0 }],
})

// AC-001 bills $1,000 in May and has $1,000 billed already this month: held. AC-002 is within plan.
const records = [
  record("media:AC-001:2026-05", "AC-001", 11, 101, 1000),
  record("media:AC-002:2026-05", "AC-002", 12, 102, 400),
  record("retainer:R1:2026-05", "", 13, 0, 300, "retainer"),
]
const versions = [version(101, "AC-001", 1000), version(102, "AC-002", 400)]

let switchOn = false
let executed = 0
/** C-402: record id -> Xero invoice number the in-Xero query returns. */
let inXeroRows: Array<{ id: number; invoice_number: string }> = []

if (typeof mock.module === "function") {
  const realDb = await import("@/db/schema")
  await mock.module("@/lib/finance/loadComposedBillingMonth", {
    namedExports: { loadComposedBillingRecordsForMonth: async () => ({ ok: true, records, versions }) },
  })
  await mock.module("@/lib/features/server", {
    namedExports: { isFeatureOn: async (key: string) => key === "billing_above_plan_hold" && switchOn },
  })
  await mock.module("@/db", {
    namedExports: {
      schema: realDb,
      getDb: () => ({
        select: () => ({ from: async () => [{ clientId: 1 }] }),
        execute: async (q: unknown) => {
          executed++
          const text = JSON.stringify(q)
          if (text.includes("SELECT r.id, x.invoice_number")) return inXeroRows
          if (text.includes("approved_lines")) return []
          return text.includes("billing_above_plan_reasons") ? [] : [{ mba: "ac-001", billing_month: "2026-05", cents: 100000 }]
        },
      }),
    },
  })
}

const { loadAccountsPack } = await import("../loadAccountsPack")

test("the record above plan is held, out of the rows and the records the pack is built from", { skip }, async () => {
  switchOn = true
  const out = await loadAccountsPack("2026-05")
  assert.ok(!("ok" in out))
  assert.deepEqual(out.rows.map((r) => r.invoiceKey), ["media:AC-002:2026-05", "retainer:R1:2026-05"])
  assert.deepEqual(out.records.map((r) => r.invoice_key), ["media:AC-002:2026-05", "retainer:R1:2026-05"])
  assert.deepEqual(
    out.held.map((h) => [h.invoiceKey, h.abovePlanCents]),
    [["media:AC-001:2026-05", 100000]],
  )
})

test("C-402: a row matched to a live Xero invoice is left out of the pack, switch on or off", { skip }, async () => {
  for (const on of [false, true]) {
    switchOn = on
    inXeroRows = [{ id: 12, invoice_number: "INV-0042" }]
    const out = await loadAccountsPack("2026-05")
    assert.ok(!("ok" in out))
    assert.ok(!out.rows.some((r) => r.invoiceKey === "media:AC-002:2026-05"))
    assert.ok(!out.records.some((r) => r.invoice_key === "media:AC-002:2026-05"))
    assert.deepEqual(
      out.inXero.map((r) => [r.invoiceKey, r.xeroInvoiceNumber, r.total]),
      [["media:AC-002:2026-05", "INV-0042", 400]],
    )
  }
  inXeroRows = []
})
