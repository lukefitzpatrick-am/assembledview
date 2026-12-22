/**
 * Extra fees (Q1006-Q1011): fixed fees inside the fee total, never a line.
 * They reach the month fee totals, the MBA fee, the schedule_months rows
 * (__service__fees), the frozen slice and the rows-to-blob read, and the
 * editor's billing window takes them back out.
 */
import "@/lib/testing/bothZones"
import assert from "node:assert/strict"
import test from "node:test"

import { buildBillingScheduleJSON } from "@/lib/billing/buildBillingSchedule"
import { parsePersistedBillingScheduleToMonths } from "@/lib/billing/parsePersistedBillingScheduleToMonths"
import { computeApprovedSlice, EXTRA_FEES_SLICE_LINE_ID } from "@/lib/finance/approvedSlice"
import type { LineItemInput } from "@/lib/finance/campaignFinancials.types"
import { computeCampaignFinancials } from "@/lib/finance/computeCampaignFinancials"
import { buildSchedulesFromMonthRows } from "@/lib/finance/scheduleMonthsSource"
import {
  campaignIsoMonths,
  extraFeesInput,
  scheduleExtraFeesCents,
  extraFeeCentsByMonth,
  extraFeesByScheduleMonth,
  readExtraFees,
  withoutExtraFees,
  type ExtraFee,
} from "@/lib/mediaplan/extraFees"
import { parseMoney } from "@/lib/money"
import { explodeScheduleToMonthRows } from "@/scripts/migration/_scheduleTransform"

const START = new Date(2026, 0, 1)
const END = new Date(2026, 1, 28)
const ef = (fees: ExtraFee[]) => extraFeesInput(fees, START, END)

function line(over: Partial<LineItemInput> = {}): LineItemInput {
  return {
    lineItemId: "billing-search::golf023SE1",
    mediaType: "search",
    buyType: "cpc",
    rate: 1,
    enteredAmount: 20_000,
    budgetIncludesFees: false,
    clientPaysForMedia: false,
    bursts: [
      { startDate: "2026-01-01", endDate: "2026-01-31", budget: 10_000 },
      { startDate: "2026-02-01", endDate: "2026-02-28", budget: 10_000 },
    ],
    approval: "approved",
    ...over,
  }
}

const FEES = { feeLoading: { feesearch: 10 } }
const EXTRAS: ExtraFee[] = [
  { id: "a", label: "Set-up fee", amountCents: 100_000, month: "2026-01" },
  { id: "b", label: "Reporting", amountCents: 50_000, month: null },
]

const money = (v: string | undefined) => parseMoney(v) ?? 0

test("a spread fee splits in whole cents with the remainder on the last month", () => {
  const byMonth = extraFeeCentsByMonth(
    [{ id: "x", label: "x", amountCents: 100_001, month: null }],
    ["2026-01", "2026-02", "2026-03"],
  )
  assert.deepEqual([...byMonth.entries()], [
    ["2026-01", 33_333],
    ["2026-02", 33_333],
    ["2026-03", 33_335],
  ])
})

test("extra fees go into the month fee and the MBA fee, and billing still equals the MBA", () => {
  const without = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END })
  const withFees = computeCampaignFinancials([line()], FEES, {
    campaignStart: START,
    campaignEnd: END,
    extraFees: ef(EXTRAS)
  })
  assert.equal(withFees.mbaScopeTotals.fee, Math.round((without.mbaScopeTotals.fee + 1_500) * 100) / 100)
  assert.equal(withFees.mbaScopeTotals.nettExGst, Math.round((without.mbaScopeTotals.nettExGst + 1_500) * 100) / 100)
  assert.equal(withFees.validation.billableEqualsMba, true)
  assert.equal(withFees.mbaFeeAdjusted, false)

  const jan = withFees.billingSchedule.find((m) => m.monthYear === "January 2026")!
  const janBefore = without.billingSchedule.find((m) => m.monthYear === "January 2026")!
  assert.equal(money(jan.extraFees), 1_250)
  const cents = (v: string | undefined) => Math.round(money(v) * 100)
  assert.equal(cents(jan.feeTotal), cents(janBefore.feeTotal) + 125_000)
  assert.equal(cents(jan.totalAmount), cents(janBefore.totalAmount) + 125_000)
  // The line's own fee is untouched: extra fees are never on a line.
  assert.deepEqual(withFees.perLine[0]!.fee, without.perLine[0]!.fee)
  // Delivery carries them too, so the persisted-schedule finance read agrees.
  const febDelivery = withFees.deliverySchedule.find((m) => m.monthYear === "February 2026")!
  assert.equal(money(febDelivery.extraFees), 250)
})

test("a picked month outside the campaign is billed there, not dropped", () => {
  const f = computeCampaignFinancials([line()], FEES, {
    campaignStart: START,
    campaignEnd: END,
    extraFees: ef([{ id: "c", label: "Wrap report", amountCents: 30_000, month: "2026-03" }])
  })
  assert.deepEqual(
    f.billingSchedule.map((m) => m.monthYear),
    ["January 2026", "February 2026", "March 2026"],
  )
  assert.equal(money(f.billingSchedule[2]!.feeTotal), 300)
  assert.equal(f.validation.billableEqualsMba, true)
})

test("a partial MBA takes only the extra fees in its months", () => {
  const f = computeCampaignFinancials([line()], FEES, {
    campaignStart: START,
    campaignEnd: END,
    extraFees: ef(EXTRAS),
    selectedMonthYears: ["February 2026"],
  })
  const full = computeCampaignFinancials([line()], FEES, {
    campaignStart: START,
    campaignEnd: END,
    selectedMonthYears: ["February 2026"],
  })
  assert.equal(f.mbaScopeTotals.fee, Math.round((full.mbaScopeTotals.fee + 250) * 100) / 100)
  assert.equal(f.validation.billableEqualsMba, true)
})

test("schedule_months get one __service__fees row per month, beside the line fee rows", () => {
  const f = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END, extraFees: ef(EXTRAS) })
  const plain = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END })
  const rows = explodeScheduleToMonthRows(1, "billing", f.billingSchedule)
  const plainRows = explodeScheduleToMonthRows(1, "billing", plain.billingSchedule)
  assert.equal(rows.failureReason, null)
  const service = rows.rows.filter((r) => r.lineItemId === "__service__fees")
  assert.deepEqual(
    service.map((r) => [r.component, r.month, r.amountCents]),
    [
      ["fee", "2026-01-01", 125_000],
      ["fee", "2026-02-01", 25_000],
    ],
  )
  const lineRows = (rs: typeof rows.rows) => rs.filter((r) => r.lineItemId !== "__service__fees")
  assert.deepEqual(lineRows(rows.rows), plainRows.rows)

  // Rows read back into a blob keep the whole fee.
  const back = buildSchedulesFromMonthRows(rows.rows)
  const jan = back.billing.find((m) => m.monthYear === "January 2026")!
  const janF = f.billingSchedule.find((m) => m.monthYear === "January 2026")!
  assert.equal(money(jan.feeTotal), money(janF.feeTotal))
})

test("a month with no line fee and an extra fee writes the extra fee once", () => {
  const f = computeCampaignFinancials([line({ bursts: [{ startDate: "2026-01-01", endDate: "2026-01-31", budget: 10_000 }] })], FEES, {
    campaignStart: START,
    campaignEnd: END,
    extraFees: ef([{ id: "d", label: "Strategy", amountCents: 40_000, month: "2026-02" }])
  })
  const rows = explodeScheduleToMonthRows(1, "billing", f.billingSchedule).rows
  const febFee = rows.filter((r) => r.month === "2026-02-01" && r.component === "fee")
  assert.deepEqual(febFee.map((r) => [r.lineItemId, r.amountCents]), [["__service__fees", 40_000]])
})

test("the frozen slice carries the extra fees on one fee-only line", () => {
  const f = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END, extraFees: ef(EXTRAS) })
  const slice = computeApprovedSlice({ financials: f })
  const extra = slice.lines.find((l) => l.lineItemId === EXTRA_FEES_SLICE_LINE_ID)!
  assert.equal(extra.feeCents, 150_000)
  assert.equal(extra.mediaCents + extra.adservingCents + extra.productionCents, 0)
  assert.equal(slice.totalCents, Math.round(f.mbaScopeTotals.nettExGst * 100))
  // Line ticks never drop them: they belong to the campaign.
  const onlyLine = computeApprovedSlice({ financials: f, approvedLineItemIds: [] })
  assert.deepEqual(onlyLine.lines.map((l) => l.lineItemId), [EXTRA_FEES_SLICE_LINE_ID])
})

test("the saved blob keeps the extra-fee part, and the editor's billing window takes it out", () => {
  const f = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END, extraFees: ef(EXTRAS) })
  const plain = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END })
  const parsed = parsePersistedBillingScheduleToMonths(JSON.parse(JSON.stringify(f.billingSchedule)))!
  assert.equal(money(parsed[0]!.extraFees), 1_250)
  assert.deepEqual(extraFeesByScheduleMonth(parsed), { "January 2026": 1_250, "February 2026": 250 })
  const editor = withoutExtraFees(parsed)
  for (const [i, m] of editor.entries()) {
    assert.equal(m.extraFees, undefined)
    assert.equal(money(m.feeTotal), money(plain.billingSchedule[i]!.feeTotal))
    assert.equal(money(m.totalAmount), money(plain.billingSchedule[i]!.totalAmount))
  }
})

test("stored values that do not parse are no extra fees; campaign months run start to end", () => {
  assert.deepEqual(readExtraFees(null), [])
  assert.deepEqual(readExtraFees([{ id: "a", label: "", amountCents: 100, month: null }]), [])
  assert.deepEqual(readExtraFees([{ id: "a", label: "x", amountCents: 1.5, month: null }]), [])
  assert.deepEqual(readExtraFees([{ id: "a", label: "x", amountCents: 100, month: "2026-13" }]), [])
  assert.deepEqual(readExtraFees(EXTRAS), EXTRAS)
  assert.deepEqual(campaignIsoMonths(new Date(2026, 10, 15), new Date(2027, 1, 2)), [
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
  ])
  assert.deepEqual(campaignIsoMonths(undefined, END), [])
})

test("a spread fee follows the campaign months, not the burst months, on every compute", () => {
  const spread: ExtraFee[] = [{ id: "s", label: "Setup", amountCents: 90_000, month: null }]
  // Campaign Jan to Mar; the line only bursts Jan and Feb. A save passes no campaign dates.
  const fees = extraFeesInput(spread, "2026-01-01", "2026-03-31")
  const save = computeCampaignFinancials([line()], FEES, { extraFees: fees })
  const editor = computeCampaignFinancials([line()], FEES, {
    campaignStart: START,
    campaignEnd: new Date(2026, 2, 31),
    extraFees: fees,
  })
  for (const f of [save, editor]) {
    assert.deepEqual(extraFeesByScheduleMonth(f.billingSchedule), {
      "January 2026": 300,
      "February 2026": 300,
      "March 2026": 300,
    })
  }
})

test("Alter Billing's rebuilt schedule keeps the extra fee part, so re-explode keeps its row", () => {
  const f = computeCampaignFinancials([line()], FEES, { campaignStart: START, campaignEnd: END, extraFees: ef(EXTRAS) })
  const rebuilt = buildBillingScheduleJSON(parsePersistedBillingScheduleToMonths(f.billingSchedule) ?? [])
  assert.equal(scheduleExtraFeesCents(rebuilt), scheduleExtraFeesCents(f.billingSchedule))
  assert.ok(scheduleExtraFeesCents(rebuilt) > 0)
})

test("campaign months read date strings by their month", () => {
  assert.deepEqual(campaignIsoMonths("2026-11-15", "2027-02-01T00:00:00Z"), ["2026-11", "2026-12", "2027-01", "2027-02"])
  assert.deepEqual(campaignIsoMonths(null, "2026-01-01"), [])
})
