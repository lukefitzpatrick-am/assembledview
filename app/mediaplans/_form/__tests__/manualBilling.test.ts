import assert from "node:assert/strict"
import test from "node:test"

import type { BillingMonth } from "@/lib/billing/types"
import type { LineOverrideMeta } from "@/lib/finance/manualBillingOverridesUi"
import {
  applyPrebillMeta,
  clearPrebillMeta,
  costPrebillMonths,
  prebillLineMonths,
  recalculateManualBillingTotals,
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
