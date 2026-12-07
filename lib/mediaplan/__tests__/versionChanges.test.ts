import assert from "node:assert/strict"
import { test } from "node:test"

import { diffPlanVersions, summariseBursts, type VersionChangesLine } from "../versionChanges"

const plan = {
  campaignName: "Summer",
  campaignStatus: "booked",
  campaignStartDate: "2026-12-01",
  campaignEndDate: "2026-12-31",
  campaignBudgetCents: 1_000_000,
  fixedFee: false,
}

function line(id: string, over: Partial<VersionChangesLine> = {}): VersionChangesLine {
  return {
    lineItemId: id,
    channel: "digi_display",
    publisher: "Nine",
    buyType: "cpm",
    bursts: [{ budget: "$1,000.00", buyAmount: "$15.00", calculatedValue: 66666.67, startDate: "2026-12-01", endDate: "2026-12-15" }],
    ...over,
  }
}

test("two identical versions: no changes", () => {
  const v = { plan, lines: [line("KRUSTY002DD1")] }
  const d = diffPlanVersions(v, structuredClone(v))
  assert.equal(d.same, true)
  assert.deepEqual(d.plan, [])
  assert.deepEqual(d.lines, [])
})

test("plan fields: dates, status and budget show before and after", () => {
  const d = diffPlanVersions(
    { plan, lines: [] },
    { plan: { ...plan, campaignStatus: "approved", campaignEndDate: "2027-01-15", campaignBudgetCents: 1_250_050 }, lines: [] },
  )
  assert.deepEqual(
    d.plan.map((f) => [f.label, f.before, f.after]),
    [
      ["Status", "booked", "approved"],
      ["End date", "2026-12-31", "2027-01-15"],
      ["Campaign budget", "$10,000.00", "$12,500.50"],
    ],
  )
})

test("lines added, removed and changed, by line item id", () => {
  const before = { plan, lines: [line("A1"), line("B1")] }
  const after = {
    plan,
    lines: [
      line("A1", {
        buyType: "cpc",
        bursts: [{ budget: "1500", buyAmount: "2", calculatedValue: 750, startDate: "2026-12-01", endDate: "2026-12-20" }],
      }),
      line("C1", { publisher: null, channel: "search" }),
    ],
  }
  const d = diffPlanVersions(before, after)
  assert.deepEqual(d.lines.map((l) => [l.kind, l.lineItemId]), [["changed", "A1"], ["added", "C1"], ["removed", "B1"]])
  const a1 = d.lines[0]!
  assert.ok(a1.kind === "changed")
  assert.deepEqual(
    a1.fields.map((f) => [f.label, f.before, f.after]),
    [
      ["Buy type", "cpm", "cpc"],
      ["Budget", "$1,000.00", "$1,500.00"],
      ["End", "2026-12-15", "2026-12-20"],
      ["Rate", "$15.00", "$2.00"],
      ["Deliverables", "66,666.67", "750"],
    ],
  )
  assert.match(d.lines[1]!.summary, /^search: \$1,000\.00, 2026-12-01 to 2026-12-15$/)
})

test("bursts: totals across bursts, earliest start, latest end; empty and bad input are safe", () => {
  const s = summariseBursts([
    { budget: "500", buyAmount: "10", calculatedValue: 50, startDate: "2026-12-10", endDate: "2026-12-20" },
    { budget: "$250.50", buyAmount: "10", calculatedValue: 25, startDate: "2026-12-01T00:00:00.000Z", endDate: "2026-12-05" },
  ])
  assert.equal(s.budget, 750.5)
  assert.equal(s.start, "2026-12-01")
  assert.equal(s.end, "2026-12-20")
  assert.equal(s.deliverables, 75)
  assert.equal(s.rates, "$10.00")
  assert.equal(s.count, 2)
  assert.equal(summariseBursts(null).count, 0)
  assert.equal(summariseBursts(null).start, "none")
  // A JSON string of bursts reads the same as the array.
  assert.equal(summariseBursts(JSON.stringify([{ budget: "500" }])).budget, 500)
  assert.equal(summariseBursts([{ budget: "abc", calculatedValue: "x" }]).budget, 0)
})

test("money moved between bursts is a change even when the totals match", () => {
  const two = (a: string, b: string) =>
    line("A1", {
      bursts: [
        { budget: a, buyAmount: "10", calculatedValue: 1, startDate: "2026-12-01", endDate: "2026-12-10" },
        { budget: b, buyAmount: "10", calculatedValue: 1, startDate: "2026-12-11", endDate: "2026-12-20" },
      ],
    })
  const d = diffPlanVersions({ plan, lines: [two("1000", "500")] }, { plan, lines: [two("500", "1000")] })
  assert.equal(d.same, false)
  const a1 = d.lines[0]!
  assert.ok(a1.kind === "changed")
  assert.deepEqual(a1.fields.map((f) => f.field), ["split"])
})

test("an old UTC timestamp and the Melbourne date-only string are the same day", () => {
  const at = (start: string) =>
    line("A1", { bursts: [{ budget: "100", buyAmount: "1", calculatedValue: 1, startDate: start, endDate: "2026-02-28" }] })
  const d = diffPlanVersions({ plan, lines: [at("2026-01-31T13:00:00.000Z")] }, { plan, lines: [at("2026-02-01")] })
  assert.equal(d.same, true)
})

test("rates keep up to 4 decimals and sort by value", () => {
  const r = (rates: string[]) =>
    summariseBursts(rates.map((buyAmount) => ({ budget: "1", buyAmount, startDate: "2026-12-01", endDate: "2026-12-02" }))).rates
  assert.notEqual(r(["0.0125"]), r(["0.0149"]))
  assert.equal(r(["10", "9"]), "$9.00, $10.00")
})
