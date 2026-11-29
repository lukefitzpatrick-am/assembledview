/**
 * C-446 (switch `invoice_lines_by_targeting`): MoliCare hartm001 Google Ads
 * lines share platform and bid strategy and differ only in targeting.
 */
import assert from "node:assert/strict"
import test from "node:test"

import type { BillingMonth } from "@/lib/billing/types"
import { groupInvoiceMediaRows, sumInvoiceLineRowsCents } from "@/lib/finance/groupInvoiceMediaRows"
import { invoiceDescriptorTargeting } from "@/lib/finance/invoiceDescriptor"
import { financeMediaLinesFromBillingMonth } from "@/lib/finance/scheduleMonthFinanceExtract"

const OCT = "October 2026"
const plan = [
  { lineItemId: "hartm001SE1", targeting: "Pre approved keywords - Men", amount: 9637.84 },
  { lineItemId: "hartm001SE2", targeting: "Pre approved keywords - Women", amount: 5967.06 },
  { lineItemId: "hartm001SE3", targeting: "Pre approved keywords - Men", amount: 4528.04 },
  { lineItemId: "hartm001SE4", targeting: "", amount: 2222.55 },
]

function lines() {
  const month = {
    monthYear: OCT,
    lineItems: {
      search: plan.map((l) => ({ id: l.lineItemId, header1: "Google Ads - AM", header2: "x", monthlyAmounts: { [OCT]: l.amount } })),
    },
  } as unknown as BillingMonth
  const byId = Object.fromEntries(
    plan.map((l) => [
      l.lineItemId,
      { platform: "Google Ads - AM", bid_strategy: "maximize_conversions", attrs: l.targeting ? { creative_targeting: l.targeting } : {} },
    ])
  )
  return financeMediaLinesFromBillingMonth(month, new Map(), byId)
}

test("off: one row per platform and bid strategy, as before", () => {
  const rows = groupInvoiceMediaRows(lines()).filter((r) => r.rowType === "line")
  assert.deepEqual(rows.map((r) => r.description), ["Google Ads - AM - Maximize conversions"])
})

test("on: each targeting keeps its row, same targeting still merges, total unchanged", () => {
  const all = lines()
  const off = groupInvoiceMediaRows(all)
  const on = groupInvoiceMediaRows(all, { splitByTargeting: true })
  assert.deepEqual(
    on.filter((r) => r.rowType === "line").map((r) => [r.description, r.amountCents]),
    [
      ["Google Ads - AM - Maximize conversions", 222255],
      ["Google Ads - AM - Maximize conversions - Pre approved keywords - Men", 1416588],
      ["Google Ads - AM - Maximize conversions - Pre approved keywords - Women", 596706],
    ]
  )
  assert.equal(sumInvoiceLineRowsCents(on), sumInvoiceLineRowsCents(off))
})

test("targeting is read for platform and bid strategy channels only", () => {
  const attrs = { creative_targeting: " Skin " }
  assert.equal(invoiceDescriptorTargeting({ mediaKey: "socialMedia", attrs }), "Skin")
  assert.equal(invoiceDescriptorTargeting({ mediaKey: "ooh", attrs }), "")
  assert.equal(invoiceDescriptorTargeting({ mediaKey: "search", attrs: {} }), "")
})
