import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { LineChartPoint } from "@/lib/pacing/lines/lineDeepDive"
import type { PacingLine } from "@/lib/pacing/lines/types"

import { campaignChartSeries, campaignOverviewPath, campaignOverviewSummary } from "../campaignOverview.js"

function line(overrides: Partial<PacingLine> = {}): PacingLine {
  return {
    mediaType: "social",
    client: "Krusty Krab",
    campaignName: "Summer Krabby Patty launch",
    mba: "krusty003",
    clientSlug: "krusty-krab",
    lineItemId: "krusty003sm1",
    platform: "Meta",
    pace: "on_track",
    kpiStatus: null,
    timePct: 50,
    linePct: 100,
    expectedToDate: 5_000,
    burstPct: null,
    spend: 5_000,
    budget: 10_000,
    burstSpend: null,
    burstBudget: null,
    remainingLine: 5_000,
    perDayLeft: 333,
    perDayPlan: 333,
    yesterday: 330,
    metrics: [],
    kpis: [],
    bursts: { index: null, total: 0, states: [] },
    why: "",
    lineStart: "2026-11-01",
    lineEnd: "2026-12-31",
    targeting: "",
    spendMode: "actual",
    sourceState: "reporting",
    burstMonth: null,
    verificationOnly: false,
    channel: "social",
    buyType: "CPM",
    fixedCost: false,
    impressions: 1_000_000,
    clicks: 9_400,
    ctr: 0.0094,
    cpc: 0.53,
    cpm: 5,
    conversions: null,
    views: null,
    remainingBurst: null,
    burstStart: null,
    burstEnd: null,
    burstDays: null,
    planBursts: [],
    ...overrides,
  }
}

const COUNT_TO = "2026-12-05"
const burst = (budget: number) => [{ index: 1, start: "2026-12-01", end: "2026-12-10", budget, calculatedValue: 0 }]
const flight = { lineStart: "2026-12-01", lineEnd: "2026-12-10" }

// A is behind: 400 of 500 expected, finishes 800 of 1,000 (Q160). B is on plan.
const a = line({ ...flight, lineItemId: "krusty005sm1", pace: "behind", budget: 1_000, expectedToDate: 500, spend: 400, linePct: 80, planBursts: burst(1_000) })
const b = line({ ...flight, lineItemId: "krusty005se1", channel: "search", budget: 2_000, expectedToDate: 1_000, spend: 1_000, linePct: 100, planBursts: burst(2_000) })
const counts = line({ ...flight, lineItemId: "krusty005as1", channel: "ad-serving", verificationOnly: true, budget: 0, spend: 0, planBursts: [] })

describe("campaignOverviewSummary", () => {
  it("adds up the dollar lines and leaves counts-only lines out of money", () => {
    const s = campaignOverviewSummary([a, b, counts], COUNT_TO)
    assert.equal(s.booked, 3_000)
    assert.equal(s.spent, 1_400)
    assert.equal(s.expected, 1_500)
    assert.equal(Math.round(s.pctOfExpected), 93)
    assert.equal(s.finish, 2_800)
    assert.equal(s.atStake, -200)
    assert.equal(s.linesToFix, 1)
    assert.equal(s.lineCount, 3)
    assert.equal(s.issues[0]?.line, a)
    assert.equal(s.countsOnly, false)
  })

  it("a line not started yet finishes on plan", () => {
    const later = line({ lineItemId: "krusty005pv1", sourceState: "not_started", budget: 5_000, expectedToDate: 0, spend: 0, linePct: Number.NaN })
    assert.equal(campaignOverviewSummary([later], COUNT_TO).atStake, 0)
  })

  it("nothing expected yet is a dash, not zero", () => {
    const s = campaignOverviewSummary([line({ expectedToDate: 0, spend: 0 })], COUNT_TO)
    assert.ok(Number.isNaN(s.pctOfExpected))
  })

  it("a line with no recompute (NaN expected) sits out of the percentage", () => {
    const unknown = line({ lineItemId: "krusty005pv1", budget: 4_000, expectedToDate: Number.NaN, spend: 900, linePct: Number.NaN })
    const s = campaignOverviewSummary([a, b, unknown], COUNT_TO)
    assert.equal(s.expected, 1_500)
    assert.equal(Math.round(s.pctOfExpected), 93)
    assert.equal(s.spent, 2_300)
  })

  it("only counts-only lines says so", () => {
    assert.equal(campaignOverviewSummary([counts], COUNT_TO).countsOnly, true)
  })

  it("counts KPIs that have a target", () => {
    const kpis = [
      { label: "CTR", delivered: "0.9%", target: "0.8%", source: "target" as const, status: "on-track" as const },
      { label: "CPC", delivered: "$2.34", target: "$1.80", source: "target" as const, status: "off-target" as const },
      { label: "CPM", delivered: "$5", target: "", source: null, status: "no-target" as const },
    ]
    const s = campaignOverviewSummary([line({ kpis })], COUNT_TO)
    assert.equal(s.kpisWithTarget, 2)
    assert.equal(s.kpisOnTarget, 1)
  })
})

describe("campaignChartSeries", () => {
  it("sums the plan, puts delivered on the counted day, and projects to the finish", () => {
    const points = campaignChartSeries([a, b, counts], COUNT_TO, null)
    assert.equal(points.length, 10)
    const day5 = points.find((p) => p.date === COUNT_TO)!
    assert.equal(Math.round(day5.expected), 1_500)
    assert.equal(day5.delivered, 1_400)
    assert.equal(day5.projected, 1_400)
    assert.equal(points.filter((p) => p.delivered != null).length, 1)
    const last = points.at(-1)!
    assert.equal(Math.round(last.expected), 3_000)
    assert.equal(Math.round(last.projected!), 2_800)
    assert.equal(points[0]!.projected, null)
  })

  const series = (perDay: number): LineChartPoint[] =>
    Array.from({ length: 10 }, (_, i) => {
      const day = i + 1
      return {
        date: `2026-12-${String(day).padStart(2, "0")}`,
        daily: day <= 5 ? perDay : null,
        dailyPlan: 0,
        delivered: day <= 5 ? perDay * day : null,
        expected: 0,
        projected: null,
      }
    })

  it("draws delivered day by day only when every dollar line's days are trusted", () => {
    const both = new Map([
      ["krusty005sm1", series(80)],
      ["krusty005se1", series(200)],
    ])
    const points = campaignChartSeries([a, b, counts], COUNT_TO, both)
    assert.equal(points.find((p) => p.date === "2026-12-03")?.delivered, 840)
    assert.equal(points.find((p) => p.date === COUNT_TO)?.delivered, 1_400)
    const one = campaignChartSeries([a, b], COUNT_TO, new Map([["krusty005sm1", series(80)]]))
    assert.equal(one.filter((p) => p.delivered != null).length, 1)
  })

  it("no projection once the campaign has finished", () => {
    const points = campaignChartSeries([a, b], "2026-12-20", null)
    assert.ok(points.every((p) => p.projected == null))
    assert.equal(points.at(-1)?.delivered, 1_400)
  })
})

describe("campaignOverviewPath", () => {
  it("marks the clicked line and where Back goes", () => {
    assert.equal(campaignOverviewPath("krusty005"), "/pacing/campaign/krusty005")
    assert.equal(campaignOverviewPath("krusty005", "krusty005sm1", "channels"), "/pacing/campaign/krusty005?line=krusty005sm1&from=channels")
  })
})
