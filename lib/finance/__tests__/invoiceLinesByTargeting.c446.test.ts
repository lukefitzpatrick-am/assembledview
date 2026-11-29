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
import { derivePlanReceivableBillingRecordsForMonth } from "@/lib/finance/deriveReceivableRecords"
import { attachFinancePlanLines } from "@/lib/finance/financeScheduleHeaders"
import { billingRecordsToFinanceCampaigns } from "@/lib/finance/billingRecordToCampaignData"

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

const money = (n: number) => "$" + n.toFixed(2)

test("end to end: targeting survives derive, merge and the billing record into the grouped rows", () => {
  const MAY = "May 2026"
  const total = plan.reduce((s, l) => s + l.amount, 0)
  const month = {
    monthYear: MAY,
    mediaTotal: money(total),
    feeTotal: money(0),
    totalAmount: money(total),
    adservingTechFees: money(0),
    production: money(0),
    mediaCosts: { search: money(total) },
    lineItems: {
      search: plan.map((l) => ({
        id: l.lineItemId,
        header1: "Google Ads - AM",
        header2: "x",
        monthlyAmounts: { [MAY]: l.amount },
        totalAmount: l.amount,
        mediaType: "Search",
      })),
    },
  } as unknown as BillingMonth
  const version: Record<string, unknown> = {
    id: 9446,
    clients_id: 11,
    client_name: "C446 Client",
    mba_number: "hartm001",
    campaign_name: "C446",
    campaign_status: "booked",
    version_number: 1,
    billingSchedule: [month],
    deliverySchedule: [month],
  }
  attachFinancePlanLines(
    version,
    plan.map((l) => ({
      lineItemId: l.lineItemId,
      publisher: null,
      platform: "Google Ads - AM",
      bidStrategy: "maximize_conversions",
      attrs: l.targeting ? { creative_targeting: l.targeting } : {},
    }))
  )
  const records = derivePlanReceivableBillingRecordsForMonth([version], 2026, 5, new Map(), new Map(), [], {
    includeNonBookedCampaigns: false,
  })
  const [campaign] = billingRecordsToFinanceCampaigns(records)
  assert.ok(campaign)
  const on = groupInvoiceMediaRows(campaign.lineItems, { splitByTargeting: true }).filter((r) => r.rowType === "line")
  assert.deepEqual(on.map((r) => r.description), [
    "Google Ads - AM - Maximize conversions",
    "Google Ads - AM - Maximize conversions - Pre approved keywords - Men",
    "Google Ads - AM - Maximize conversions - Pre approved keywords - Women",
  ])
  const off = groupInvoiceMediaRows(campaign.lineItems).filter((r) => r.rowType === "line")
  assert.deepEqual(off.map((r) => r.description), ["Google Ads - AM - Maximize conversions"])
})
