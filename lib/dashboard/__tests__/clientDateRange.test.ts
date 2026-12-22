import "@/lib/testing/bothZones"
import assert from "node:assert/strict"
import test from "node:test"

import {
  CLIENT_ALL_TIME_END,
  CLIENT_ALL_TIME_START,
  campaignFlightOverlapsRange,
  campaignMonthsFromStacked,
  clampMonthlyAmountsToRange,
  resolveClientDashboardRange,
} from "../clientDateRange"

const NOW = new Date(2026, 7, 13) // 13 Aug 2026 local → FY26 = 2026-07-01 .. 2027-06-30

test("resolveClientDashboardRange: no params equals current AU FY (not all-time)", () => {
  const resolved = resolveClientDashboardRange({ now: NOW })
  assert.equal(resolved.rangeStartISO, "2026-07-01")
  assert.equal(resolved.rangeEndISO, "2027-06-30")
  assert.notEqual(resolved.rangeStartISO, CLIENT_ALL_TIME_START)
})

test("resolveClientDashboardRange: fy param translates to that FY window", () => {
  assert.deepEqual(resolveClientDashboardRange({ fy: "2025", now: NOW }), {
    rangeStartISO: "2025-07-01",
    rangeEndISO: "2026-06-30",
  })
  assert.deepEqual(resolveClientDashboardRange({ fy: "all", now: NOW }), {
    rangeStartISO: CLIENT_ALL_TIME_START,
    rangeEndISO: CLIENT_ALL_TIME_END,
  })
})

test("resolveClientDashboardRange: startDate/endDate win over fy; inverted swapped; invalid ignored", () => {
  assert.deepEqual(
    resolveClientDashboardRange({
      startDate: "2026-03-01",
      endDate: "2026-03-31",
      fy: "2025",
      now: NOW,
    }),
    { rangeStartISO: "2026-03-01", rangeEndISO: "2026-03-31" },
  )
  assert.deepEqual(
    resolveClientDashboardRange({
      startDate: "2026-06-01",
      endDate: "2026-03-01",
      now: NOW,
    }),
    { rangeStartISO: "2026-03-01", rangeEndISO: "2026-06-01" },
  )
  assert.deepEqual(
    resolveClientDashboardRange({ startDate: "13/08/2026", endDate: "nope", now: NOW }),
    { rangeStartISO: "2026-07-01", rangeEndISO: "2027-06-30" },
  )
})

test("campaignFlightOverlapsRange: overlap not containment; missing dates excluded", () => {
  assert.equal(
    campaignFlightOverlapsRange("2026-01-01", "2026-12-31", "2026-07-01", "2027-06-30"),
    true,
  )
  assert.equal(
    campaignFlightOverlapsRange("2025-01-01", "2025-06-30", "2026-07-01", "2027-06-30"),
    false,
  )
  assert.equal(campaignFlightOverlapsRange(null, null, "2026-07-01", "2027-06-30"), false)
  assert.equal(
    campaignFlightOverlapsRange("2026-08-01", null, "2026-07-01", "2027-06-30"),
    true,
  )
})

test("clampMonthlyAmountsToRange: half-inside campaign contributes only inside months", () => {
  const months = [
    { yearMonth: "2026-06", amount: 100 },
    { yearMonth: "2026-07", amount: 200 },
    { yearMonth: "2026-08", amount: 300 },
  ]
  assert.equal(clampMonthlyAmountsToRange(months, "2026-07-01", "2027-06-30"), 500)
  assert.equal(clampMonthlyAmountsToRange(months, "2026-08-01", "2026-08-31"), 300)
})

test("campaignMonthsFromStacked carries platformAmount and omits it when absent", () => {
  const range = { rangeStartISO: "2026-07-01", rangeEndISO: "2027-06-30" }
  const withPlatform = campaignMonthsFromStacked(
    [{ month: "Sep", data: [{ campaignName: "Open", amount: 150, platformAmount: 100 }] }],
    range,
  )
  assert.deepEqual(withPlatform.get("Open"), [
    { yearMonth: "2026-09", amount: 150, platformAmount: 100 },
  ])

  const missing = campaignMonthsFromStacked(
    [{ month: "Sep", data: [{ campaignName: "Open", amount: 150 }] }],
    range,
  )
  const row = missing.get("Open")?.[0]
  assert.equal(row?.amount, 150)
  assert.equal(row?.platformAmount, undefined)
})

test("campaignMonthsFromStacked keys by MBA when the payload has it (C-822)", () => {
  const range = { rangeStartISO: "2026-07-01", rangeEndISO: "2027-06-30" }
  const months = campaignMonthsFromStacked(
    [
      {
        month: "Sep",
        data: [
          { campaignName: "Same Name (a1)", mbaNumber: "a1", amount: 100 },
          { campaignName: "Same Name (b2)", mbaNumber: "b2", amount: 300 },
        ],
      },
    ],
    range,
  )
  assert.deepEqual(months.get("a1"), [{ yearMonth: "2026-09", amount: 100 }])
  assert.deepEqual(months.get("b2"), [{ yearMonth: "2026-09", amount: 300 }])
})
