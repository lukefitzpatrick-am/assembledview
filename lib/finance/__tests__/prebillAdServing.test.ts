import "@/lib/testing/bothZones"
import assert from "node:assert/strict"
import test from "node:test"

import { attachOverridesToLineInputs } from "../billingOverrides.js"
import { computeCampaignFinancials } from "../computeCampaignFinancials.js"
import { collectScheduleLineDetailViolations } from "../attachScheduleLineDetail.js"
import type { LineItemInput } from "../campaignFinancials.types.js"
import { reconcileOverrideSources } from "@/lib/data/savePlan"
import { explodeScheduleToMonthRows } from "../../../scripts/migration/_scheduleTransform.js"

const ID = "billing-digiDisplay::PB001DD001"
const opts = { getRateForMediaType: (t: string) => (t === "digiDisplay" ? 0.1 : 0) }

/** One display line, $3,000 over Jun-Jul 2026, 3m impressions → $300 ad serving at $0.10 CPM. */
function line(over?: Partial<LineItemInput>): LineItemInput {
  return {
    lineItemId: ID,
    mediaType: "digiDisplay",
    buyType: "cpm",
    rate: 1,
    enteredAmount: 3_000,
    budgetIncludesFees: false,
    clientPaysForMedia: false,
    feePct: 0,
    bursts: [{ startDate: "2026-06-01", endDate: "2026-07-31", budget: 3_000, buyAmount: 1, deliverables: 3_000_000 }],
    approval: "approved",
    ...over,
  }
}

const money = (v: string | undefined) => Number(String(v ?? 0).replace(/[^0-9.-]/g, "")) || 0
const month = (f: ReturnType<typeof computeCampaignFinancials>, my: string) =>
  f.billingSchedule.find((m) => m.monthYear === my)
const adTotal = (f: ReturnType<typeof computeCampaignFinancials>) =>
  Math.round(f.billingSchedule.reduce((s, m) => s + money(m.adservingTechFees), 0) * 100) / 100

test("auto: ad serving follows the bursts", () => {
  const f = computeCampaignFinancials([line()], { feeLoading: {} }, opts)
  assert.ok(money(month(f, "June 2026")?.adservingTechFees) > 0)
  assert.ok(money(month(f, "July 2026")?.adservingTechFees) > 0)
})

test("Prebill to a month before the start moves media, fee and ad serving there, in date order", () => {
  const auto = computeCampaignFinancials([line()], { feeLoading: {} }, opts)
  const total = adTotal(auto)
  const rows = [
    { line_item_id: "PB001DD001", component: "media", mode: "manual", reason: "prepayment", months: [{ month: "2026-04", amount: 3_000 }], date_basis: "x" },
    { line_item_id: "PB001DD001", component: "adserving", mode: "manual", reason: "prepayment", months: [{ month: "2026-04", amount: total }], date_basis: "x" },
  ]
  const f = computeCampaignFinancials(attachOverridesToLineInputs([line()], rows), { feeLoading: {} }, opts)

  assert.deepEqual(f.billingSchedule.map((m) => m.monthYear), ["April 2026", "June 2026", "July 2026"])
  const apr = month(f, "April 2026")!
  assert.equal(money(apr.mediaTotal), 3_000)
  assert.equal(money(apr.adservingTechFees), total)
  assert.equal(money(month(f, "June 2026")?.adservingTechFees), 0)
  assert.equal(money(month(f, "July 2026")?.adservingTechFees), 0)
  assert.equal(adTotal(f), total)
  assert.equal(collectScheduleLineDetailViolations(f.billingSchedule).length, 0)
  const li = apr.lineItems?.digiDisplay?.find((x) => x.id === ID)
  assert.equal(li?.adServingMonthlyAmounts?.["April 2026"], total)
  // Delivery stays on the bursts.
  assert.ok(money(f.deliverySchedule.find((m) => m.monthYear === "June 2026")?.adservingTechFees) > 0)
})

test("a stale stored ad serving amount is rescaled to the line's ad serving today", () => {
  const total = adTotal(computeCampaignFinancials([line()], { feeLoading: {} }, opts))
  const f = computeCampaignFinancials(
    [line({ adServingOverride: { mode: "manual", reason: "prepayment", dateBasis: "x", months: [{ month: "2026-06", amount: 999 }] } })],
    { feeLoading: {} },
    opts,
  )
  assert.equal(money(month(f, "June 2026")?.adservingTechFees), total)
  assert.equal(money(month(f, "July 2026")?.adservingTechFees), 0)
})

test("schedule rows: an adserving override row is stamped, never re-amounted or added", () => {
  const total = adTotal(computeCampaignFinancials([line()], { feeLoading: {} }, opts))
  const f = computeCampaignFinancials(
    [line({ adServingOverride: { mode: "manual", dateBasis: "x", months: [{ month: "2026-06", amount: total }] } })],
    { feeLoading: {} },
    opts,
  )
  const exploded = explodeScheduleToMonthRows(7, "billing", f.billingSchedule)
  const rows = reconcileOverrideSources(exploded.rows, [
    { lineItemId: ID, component: "adserving", months: [{ month: "2026-06", amount: 1 }, { month: "2026-09", amount: 5 }] },
  ])
  const ad = rows.filter((r) => r.component === "adserving" && r.amountCents !== 0)
  assert.equal(ad.length, 1)
  assert.equal(ad[0]!.source, "override")
  assert.equal(ad[0]!.amountCents, Math.round(total * 100))
  assert.equal(rows.some((r) => String(r.month).startsWith("2026-09")), false)
  // A media reconcile is untouched by the adserving row.
  assert.equal(rows.filter((r) => r.component === "media" && r.source === "override").length, 0)
})
