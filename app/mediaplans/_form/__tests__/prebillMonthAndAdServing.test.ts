import assert from "node:assert/strict"
import test from "node:test"

import type { BillingMonth } from "@/lib/billing/types"
import { resetLineToAutoTemplate } from "@/lib/billing/manualBillingTransitions"
import { applyBillingOverrideRowsToMonths, type LineOverrideMeta } from "@/lib/finance/manualBillingOverridesUi"
import { layerDraftMonthsOntoOverrideRows } from "@/lib/finance/resolveMbaBillingModalState"
import {
  applyPrebillMeta,
  buildPrebillPrompt,
  prebillLineMonths,
  prebillMonthOptions,
  unprebillLineMonths,
} from "../manualBilling"

const LINE = "billing-digiDisplay::D1"
const AUG = "August 2026"
const SEP = "September 2026"

function month(monthYear: string): BillingMonth {
  return {
    monthYear,
    mediaTotal: "$1,000.00",
    feeTotal: "$100.00",
    totalAmount: "$1,130.00",
    adservingTechFees: "$30.00",
    production: "$0.00",
    mediaCosts: { digiDisplay: "$1,000.00" } as BillingMonth["mediaCosts"],
    lineItems: {
      digiDisplay: [
        {
          id: LINE,
          header1: "Site",
          header2: "Display",
          monthlyAmounts: { [AUG]: 1_000, [SEP]: 1_000 },
          feeMonthlyAmounts: { [AUG]: 100, [SEP]: 100 },
          adServingMonthlyAmounts: { [AUG]: 30, [SEP]: 30 },
          totalAmount: 2_000,
          totalFeeAmount: 200,
          totalAdServingAmount: 60,
          billingMode: "auto",
        },
      ],
    },
  } as BillingMonth
}
const twoMonths = () => [month(AUG), month(SEP)]
const lineIn = (m: BillingMonth) => (m.lineItems as any).digiDisplay[0]
const money = (v: string | undefined) => Number(String(v ?? 0).replace(/[^0-9.-]/g, ""))

test("month options: three months before the start, then every campaign month", () => {
  const { options, defaultMonth } = prebillMonthOptions(twoMonths(), twoMonths())
  assert.deepEqual(options, ["May 2026", "June 2026", "July 2026", AUG, SEP])
  assert.equal(defaultMonth, AUG)
})

test("the dialog offers the scope only when the line has a fee", () => {
  const p = buildPrebillPrompt({
    mediaKey: "digiDisplay", lineItemId: LINE, months: twoMonths(), autoReferenceMonths: null,
    lineFeeTotal: 0, rememberedScope: null, lastScope: "media_and_fee",
  })
  assert.equal(p.showScope, false)
  assert.equal(p.defaultScope, "media_and_fee")
  assert.equal(p.monthOptions.length, 5)
})

test("prebill into a later campaign month moves media and ad serving there; headers follow", () => {
  const out = prebillLineMonths({ months: twoMonths(), autoReferenceMonths: twoMonths(), mediaKey: "digiDisplay", lineItemId: LINE, scope: "media_only", targetMonthYear: SEP })
  assert.equal(out.adServingMoved, true)
  assert.equal(lineIn(out.months[1]!).monthlyAmounts[SEP], 2_000)
  assert.equal(lineIn(out.months[1]!).adServingMonthlyAmounts[SEP], 60)
  assert.equal(lineIn(out.months[0]!).adServingMonthlyAmounts[AUG], 0)
  assert.equal(money(out.months[0]!.adservingTechFees), 0)
  assert.equal(money(out.months[1]!.adservingTechFees), 60)
  assert.equal(lineIn(out.months[1]!).adServingBillingMode, "manual")
})

test("prebill before the start adds the months up to it; untick puts everything back and drops them", () => {
  const pre = prebillLineMonths({ months: twoMonths(), autoReferenceMonths: twoMonths(), mediaKey: "digiDisplay", lineItemId: LINE, scope: "media_and_fee", targetMonthYear: "June 2026" })
  assert.deepEqual(pre.months.map((m) => m.monthYear), ["June 2026", "July 2026", AUG, SEP])
  const jun = pre.months[0]!
  assert.equal(lineIn(jun).monthlyAmounts["June 2026"], 2_000)
  assert.equal(lineIn(jun).feeMonthlyAmounts["June 2026"], 200)
  assert.equal(lineIn(jun).adServingMonthlyAmounts["June 2026"], 60)
  assert.equal(money(jun.adservingTechFees), 60)
  assert.equal(money(pre.months[2]!.adservingTechFees), 0)

  const undone = unprebillLineMonths({ months: pre.months, mediaKey: "digiDisplay", lineItemId: LINE, autoReferenceMonths: twoMonths() })!
  assert.deepEqual(undone.months.map((m) => m.monthYear), [AUG, SEP])
  assert.equal(lineIn(undone.months[1]!).adServingMonthlyAmounts[SEP], 30)
  assert.equal(money(undone.months[0]!.adservingTechFees), 30)
  assert.equal(lineIn(undone.months[0]!).adServingBillingMode, "auto")
})

test("the pending rows carry an adserving row for the save", () => {
  const pre = prebillLineMonths({ months: twoMonths(), autoReferenceMonths: twoMonths(), mediaKey: "digiDisplay", lineItemId: LINE, scope: "media_only", targetMonthYear: "July 2026" })
  const meta = new Map<string, LineOverrideMeta[]>()
  applyPrebillMeta(meta, LINE, pre.feeMoved, pre.adServingMoved)
  const rows = layerDraftMonthsOntoOverrideRows([], pre.months, meta)
  const ad = rows.find((r) => r.component === "adserving")
  assert.ok(ad)
  assert.equal(ad!.reason, "prepayment")
  assert.deepEqual((ad!.months as { month: string; amount: number }[]).filter((m) => m.amount), [{ month: "2026-07", amount: 60 }])
  assert.ok(rows.find((r) => r.component === "media"))
})

test("reset to auto brings ad serving and its headers back, including a month before the start", () => {
  const pre = prebillLineMonths({ months: twoMonths(), autoReferenceMonths: twoMonths(), mediaKey: "digiDisplay", lineItemId: LINE, scope: "media_only", targetMonthYear: "July 2026" })
  const fmt = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })
  const reset = resetLineToAutoTemplate(pre.months, twoMonths(), "digiDisplay", LINE, fmt)!
  assert.equal(money(reset[0]!.adservingTechFees), 0)
  assert.equal(lineIn(reset[0]!).adServingMonthlyAmounts["July 2026"] ?? 0, 0)
  assert.equal(money(reset[1]!.adservingTechFees), 30)
  assert.equal(money(reset[2]!.adservingTechFees), 30)
  assert.equal(lineIn(reset[1]!).adServingBillingMode, "auto")
})

test("a reloaded plan keeps its saved adserving row on the next Apply", () => {
  const saved = [
    { line_item_id: "D1", component: "media", mode: "manual", reason: "prepayment", months: [{ month: "2026-08", amount: 2_000 }], date_basis: "x" },
    { line_item_id: "D1", component: "adserving", mode: "manual", reason: "prepayment", months: [{ month: "2026-08", amount: 60 }], date_basis: "x" },
  ]
  const { months, metaByLine } = applyBillingOverrideRowsToMonths(twoMonths(), saved)
  assert.equal(lineIn(months[1]!).adServingBillingMode, "manual")
  const rows = layerDraftMonthsOntoOverrideRows([], months, metaByLine)
  const ad = rows.find((r) => r.component === "adserving")
  assert.ok(ad)
  assert.equal(ad!.reason, "prepayment")
})
