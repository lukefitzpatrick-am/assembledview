import assert from "node:assert/strict"
import test from "node:test"

import type { BillingMonth } from "@/lib/billing/types"
import type { LineOverrideMeta } from "@/lib/finance/manualBillingOverridesUi"
import {
  applyManualBillingCellEdit,
  applyPrebillMeta,
  clearPrebillMeta,
  costPrebillMonths,
  prebillLineMonths,
  recalculateManualBillingTotals,
  resetCostBucketMonths,
  unprebillLineMonths,
} from "../manualBilling"

const LINE = "billing-search::L1"

function month(monthYear: string, fee: number): BillingMonth {
  return {
    monthYear,
    mediaTotal: "$10,000.00",
    feeTotal: `$${fee.toFixed(2)}`,
    totalAmount: "$0.00",
    adservingTechFees: "$0.00",
    production: "$0.00",
    mediaCosts: { search: "$10,000.00" } as BillingMonth["mediaCosts"],
    lineItems: {
      search: [
        {
          id: LINE,
          header1: "Google",
          header2: "Search",
          monthlyAmounts: { "August 2026": 10_000, "September 2026": 10_000 },
          feeMonthlyAmounts: { "August 2026": 500, "September 2026": 500 },
          totalAmount: 20_000,
          totalFeeAmount: 1_000,
          billingMode: "auto",
        },
      ],
    },
  } as BillingMonth
}
const twoMonths = () => [month("August 2026", 500), month("September 2026", 500)]
const lineIn = (m: BillingMonth) => (m.lineItems as any).search[0]

test("recalculate writes each month's media and grand total and returns the schedule total", () => {
  const months = twoMonths()
  assert.equal(recalculateManualBillingTotals(months), 21_000)
  assert.equal(months[0]!.totalAmount, "$10,500.00")
})

test("prebill moves the line's media to its first month, keeps a snapshot, and never writes into the input", () => {
  const input = twoMonths()
  const before = JSON.stringify(input)
  const out = prebillLineMonths({ months: input, autoReferenceMonths: [], mediaKey: "search", lineItemId: LINE, scope: "media_only" })
  assert.equal(JSON.stringify(input), before)
  assert.equal(lineIn(out.months[0]!).monthlyAmounts["August 2026"], 20_000)
  assert.equal(lineIn(out.months[0]!).monthlyAmounts["September 2026"], 0)
  assert.equal(out.feeMoved, false)
  assert.deepEqual(lineIn(out.months[0]!).preBillSnapshot, { "August 2026": 10_000, "September 2026": 10_000 })
})

test("media and fee prebill moves the fee too; unchecking puts the snapshot back", () => {
  const pre = prebillLineMonths({ months: twoMonths(), autoReferenceMonths: null, mediaKey: "search", lineItemId: LINE, scope: "media_and_fee" })
  assert.equal(pre.feeMoved, true)
  assert.equal(lineIn(pre.months[0]!).feeMonthlyAmounts["August 2026"], 1_000)
  const undone = unprebillLineMonths({ months: pre.months, mediaKey: "search", lineItemId: LINE })!
  assert.equal(lineIn(undone.months[1]!).monthlyAmounts["September 2026"], 10_000)
  assert.equal(undone.months[1]!.mediaCosts.search, "$10,000.00")
})

test("unchecking a line with no snapshot changes nothing", () => {
  assert.equal(unprebillLineMonths({ months: twoMonths(), mediaKey: "search", lineItemId: LINE }), null)
})

test("cost prebill moves the fee to month 1, and unchecking restores it from the snapshot", () => {
  const input = twoMonths()
  const on = costPrebillMonths({ months: input, costKey: "fee", checked: true, snapshot: undefined })
  assert.deepEqual(on.snapshot, ["$500.00", "$500.00"])
  assert.deepEqual(on.months.map((m) => m.feeTotal), ["$1,000.00", "$0.00"])
  assert.equal(input[1]!.feeTotal, "$500.00", "the input months are not written")
  const off = costPrebillMonths({ months: on.months, costKey: "fee", checked: false, snapshot: on.snapshot })
  assert.deepEqual(off.months.map((m) => m.feeTotal), ["$500.00", "$500.00"])
  assert.equal(off.snapshot, undefined)
})

test("prebill meta: fee follows only when it moved; unchecking leaves the line manual without prepayment", () => {
  const meta = new Map<string, LineOverrideMeta[]>()
  applyPrebillMeta(meta, LINE, true)
  assert.deepEqual(meta.get(LINE)!.map((m) => [m.component, m.reason]).sort(), [["fee", "prepayment"], ["media", "prepayment"]])
  applyPrebillMeta(meta, LINE, false)
  assert.deepEqual(meta.get(LINE)!.map((m) => m.component), ["media"])
  clearPrebillMeta(meta, LINE)
  assert.deepEqual(meta.get(LINE), [{ mode: "manual", reason: "manual", dateBasis: "", component: "media" }])
})

const cellEdit = (over: Partial<Parameters<typeof applyManualBillingCellEdit>[0]>) =>
  applyManualBillingCellEdit({
    months: twoMonths(),
    index: 0,
    type: "fee",
    rawValue: "$0",
    scopeLines: [],
    balancerOn: true,
    ...over,
  })

test("cell edit: a fee change recalculates the month and returns the schedule total (C-280)", () => {
  const out = cellEdit({ type: "fee", rawValue: "$750" })
  assert.equal(out.months[0]!.feeTotal, "$750.00")
  assert.equal(out.months[0]!.totalAmount, "$10,750.00")
  assert.equal(out.total, 21_250)
})

test("cell edit: a month with no mediaCosts gets zeroed channels before the write", () => {
  const months = twoMonths()
  delete (months[0] as any).mediaCosts
  const out = cellEdit({ months, type: "media", mediaKey: "search", rawValue: "$1,000" })
  assert.equal(out.months[0]!.mediaCosts.search, "$1,000.00")
  assert.equal(out.months[0]!.mediaCosts.production, "$0.00")
  assert.equal(out.months[0]!.mediaTotal, "$1,000.00")
})

test("cell edit: a typed line month rebalances against the auto reference, and client-pays balances to zero", () => {
  const typed = { type: "lineItem" as const, mediaKey: "search", lineItemId: LINE, monthYear: "August 2026", rawValue: "4000" }
  const out = cellEdit({ ...typed, autoReferenceMonths: twoMonths() })
  assert.equal(lineIn(out.months[0]!).monthlyAmounts["August 2026"], 4_000)
  assert.equal(lineIn(out.months[0]!).monthlyAmounts["September 2026"], 16_000)
  assert.equal(lineIn(out.months[0]!).billingMode, "manual")

  const paid = cellEdit({ ...typed, scopeLines: [{ lineItemId: LINE, flags: { clientPaysForMedia: true } }] })
  const amounts = lineIn(paid.months[0]!).monthlyAmounts
  assert.equal(amounts["August 2026"] + amounts["September 2026"], 0)
})

test("cell edit: a typed Production line month also writes the month's production", () => {
  const months = twoMonths().map((m) => {
    const li = (m.lineItems as any).search
    return { ...m, lineItems: { production: li }, mediaCosts: { production: "$10,000.00" }, production: "$10,000.00" } as BillingMonth
  })
  const out = cellEdit({ months, type: "lineItem", mediaKey: "production", lineItemId: LINE, monthYear: "August 2026", rawValue: "2500", balancerOn: false })
  assert.equal(out.months[0]!.production, "$2,500.00")
  assert.equal(out.months[0]!.mediaCosts.production, "$2,500.00")
})

test("cost Reset copies only that bucket from the auto months and never writes into the input (C-280 R3)", () => {
  const input = twoMonths()
  input[0]!.feeTotal = "$900.00"
  input[0]!.adservingTechFees = "$40.00"
  const before = JSON.stringify(input)
  const out = resetCostBucketMonths(input, twoMonths(), "fee")
  assert.equal(JSON.stringify(input), before)
  assert.equal(out.months[0]!.feeTotal, "$500.00")
  assert.equal(out.months[0]!.adservingTechFees, "$40.00")
  assert.equal(out.total, 21_040)
})
