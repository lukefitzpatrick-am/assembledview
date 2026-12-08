import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { CampaignDetailDailyTableRow } from "@/lib/pacing/detail/types"

import {
  lineChartSeries,
  lineDailyMatchesCard,
  lineDays,
} from "../lineDeepDive.js"

function row(
  date: string,
  lines: Array<[string, number, number]>,
): CampaignDetailDailyTableRow {
  return {
    date,
    spend: 0,
    impressions: 0,
    clicks: 0,
    views: 0,
    results: 0,
    lines: lines.map(([lineItemId, spend, impressions]) => ({
      lineItemId,
      label: lineItemId,
      spend,
      impressions,
      clicks: 0,
      views: 0,
      results: 0,
    })),
  }
}

const base = {
  // Krusty Krab demo line: $1,000 over 10 days, $100 a day.
  planBursts: [
    {
      index: 0,
      start: "2026-12-01",
      end: "2026-12-10",
      budget: 1_000,
      calculatedValue: 100_000,
    },
  ],
  expectedToDate: 500,
  spend: 400,
  budget: 1_000,
  linePct: 80,
  verificationOnly: false,
  lineStart: "2026-12-01",
  lineEnd: "2026-12-10",
}

describe("lineDays", () => {
  it("keeps one line's days, matching the id without case, oldest first", () => {
    const table = [
      row("2026-12-02", [
        ["KRUSTY003SM1", 50, 10],
        ["krusty003sm2", 9, 9],
      ]),
      row("2026-12-01", [["krusty003sm1", 40, 8]]),
    ]
    const days = lineDays(table, "krusty003sm1")
    assert.deepEqual(
      days.map((d) => [d.date, d.spend]),
      [
        ["2026-12-01", 40],
        ["2026-12-02", 50],
      ],
    )
  })
})

describe("lineChartSeries", () => {
  const days = lineDays(
    [1, 2, 3, 4, 5].map((n) => row(`2026-12-0${n}`, [["l1", 80, 1000]])),
    "l1",
  )

  it("runs from first burst start to last burst end, delivered stops at the count day", () => {
    const pts = lineChartSeries(base, days, "2026-12-05")
    assert.equal(pts.length, 10)
    assert.equal(pts[4]!.delivered, 400)
    assert.equal(pts[5]!.delivered, null)
    assert.equal(pts[5]!.daily, null)
    assert.equal(pts[9]!.expected, 1_000)
  })

  it("scales the plan so expected on the count day equals the line's expectedToDate", () => {
    const pts = lineChartSeries(
      { ...base, expectedToDate: 250 },
      days,
      "2026-12-05",
    )
    assert.equal(Math.round(pts[4]!.expected), 250)
    assert.equal(Math.round(pts[4]!.dailyPlan), 50)
    // The rest of the plan is booked minus expected, so the plan still ends at booked.
    assert.equal(Math.round(pts[9]!.expected), 1_000)
  })

  it("leaves delivered out when the daily rows do not match the card, projection starts at the card's spend", () => {
    const pts = lineChartSeries(
      { ...base, spend: 450 },
      days,
      "2026-12-05",
      false,
    )
    assert.ok(pts.every((p) => p.delivered == null && p.daily == null))
    assert.equal(pts[4]!.projected, 450)
  })

  it("does not count NaN expected as a scale", () => {
    const pts = lineChartSeries(
      { ...base, expectedToDate: Number.NaN, linePct: Number.NaN },
      days,
      "2026-12-05",
    )
    assert.equal(pts[9]!.expected, 1_000)
    assert.ok(pts.every((p) => p.projected == null))
  })

  it("projects from today's total to the same finish the action list uses", () => {
    const pts = lineChartSeries(base, days, "2026-12-05")
    // 80% pace: 400 + 500 x 0.8 = 800 projected finish.
    assert.equal(pts[3]!.projected, null)
    assert.equal(pts[4]!.projected, 400)
    assert.equal(Math.round(pts[9]!.projected!), 800)
  })

  it("does not project after the line ends", () => {
    const pts = lineChartSeries(base, days, "2026-12-12")
    assert.ok(pts.every((p) => p.projected == null))
  })

  it("charts counts-only lines on impressions against planned deliverables, no projection", () => {
    const pts = lineChartSeries(
      { ...base, verificationOnly: true },
      days,
      "2026-12-05",
    )
    assert.equal(pts[4]!.delivered, 5_000)
    assert.equal(pts[4]!.expected, 50_000)
    assert.ok(pts.every((p) => p.projected == null))
  })

  it("returns nothing without dates", () => {
    assert.deepEqual(
      lineChartSeries(
        { ...base, planBursts: [], lineStart: null, lineEnd: null },
        days,
        "2026-12-05",
      ),
      [],
    )
  })
})

describe("lineDailyMatchesCard", () => {
  const card = {
    verificationOnly: false,
    channel: "social" as const,
    spendMode: "actual" as const,
    fixedCost: false,
    platform: "Meta",
  }
  it("trusts actual platform spend only", () => {
    assert.equal(lineDailyMatchesCard(card), true)
    assert.equal(
      lineDailyMatchesCard({ ...card, spendMode: "estimated" }),
      false,
    )
    assert.equal(lineDailyMatchesCard({ ...card, fixedCost: true }), false)
    assert.equal(lineDailyMatchesCard({ ...card, channel: "direct" }), false)
  })
  it("trusts CM360 counts but not partner-reported counts", () => {
    assert.equal(
      lineDailyMatchesCard({
        ...card,
        channel: "ad-serving",
        verificationOnly: true,
        spendMode: null,
        platform: "CM360",
      }),
      true,
    )
    assert.equal(
      lineDailyMatchesCard({
        ...card,
        channel: "ad-serving",
        verificationOnly: true,
        spendMode: null,
        platform: "Channel Factory",
      }),
      false,
    )
  })
})
