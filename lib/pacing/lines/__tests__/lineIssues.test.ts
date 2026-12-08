import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { LineCardKpi, LineCardModel } from "@/lib/pacing/channel/lineCardTypes"

import { compareIssues, kpiChipsForLine, lineIssue, lineMoneyAtStake } from "../lineIssues.js"

function line(overrides: Partial<LineCardModel> = {}): LineCardModel {
  return {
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

const AS_OF = "2026-12-07"

const offCpc: LineCardKpi = { label: "CPC", delivered: "$2.34", target: "$1.80", source: "target", status: "off-target" }

describe("lineIssue", () => {
  it("on track with no KPI problem needs nobody", () => {
    assert.equal(lineIssue(line(), AS_OF), null)
  })

  it("behind is a fix item with money short and a daily budget to set", () => {
    const issue = lineIssue(line({ pace: "behind", linePct: 78, spend: 3_900, perDayLeft: 539 }), AS_OF)
    assert.equal(issue?.kind, "behind")
    assert.equal(issue?.urgency, "fix")
    assert.equal(issue?.moneyAtStake, -2_200)
    assert.match(issue!.what, /78% of expected/)
    assert.match(issue!.what, /\$2,200 short/)
    assert.equal(issue?.suggestion, "Raise the daily budget to about $540")
  })

  it("over pacing is a fix item with money over", () => {
    const issue = lineIssue(line({ pace: "over_pacing", linePct: 124, spend: 6_200, perDayLeft: 148 }), AS_OF)
    assert.equal(issue?.kind, "over_pacing")
    assert.equal(issue?.moneyAtStake, 2_400)
    assert.equal(issue?.suggestion, "Cap the daily budget at about $150")
  })

  it("ahead is a watch item", () => {
    assert.equal(lineIssue(line({ pace: "ahead", linePct: 112 }), AS_OF)?.urgency, "watch")
  })

  it("no delivery after the start is a fix item; booked is all at stake", () => {
    const issue = lineIssue(line({ pace: "no_data", spend: 0, linePct: 0, sourceState: "no_source" }), AS_OF)
    assert.equal(issue?.kind, "no_delivery")
    assert.equal(issue?.moneyAtStake, -10_000)
    assert.match(issue!.what, /No delivery has landed/)
  })

  it("not started and ended lines are left off", () => {
    assert.equal(lineIssue(line({ pace: "no_data", spend: 0, sourceState: "not_started" }), AS_OF), null)
    assert.equal(lineIssue(line({ pace: "behind", ended: true }), AS_OF), null)
  })

  it("an off-target KPI on a line on pace is a watch item naming the KPI", () => {
    const issue = lineIssue(line({ kpis: [offCpc] }), AS_OF)
    assert.equal(issue?.kind, "kpi_off")
    assert.equal(issue?.urgency, "watch")
    assert.match(issue!.what, /CPC is \$2\.34 against a \$1\.80 target/)
  })

  it("pace wins over a KPI problem on the same line", () => {
    assert.equal(lineIssue(line({ pace: "behind", linePct: 80, kpis: [offCpc] }), AS_OF)?.kind, "behind")
  })

  it("counts-only lines carry no money and no budget suggestion", () => {
    assert.equal(lineMoneyAtStake(line({ verificationOnly: true })), null)
    const issue = lineIssue(line({ verificationOnly: true, pace: "behind", linePct: 70, perDayLeft: 120_000 }), AS_OF)
    assert.equal(issue?.moneyAtStake, null)
    assert.match(issue!.what, /Served delivery is 70% of expected/)
    assert.doesNotMatch(issue!.suggestion, /\$/)
  })

  it("a line whose own flight ended before the counted day is left off", () => {
    assert.equal(lineIssue(line({ pace: "behind", linePct: 60, lineEnd: "2026-12-01" }), AS_OF), null)
  })

  it("money at stake is null for a pace that is not a number", () => {
    assert.equal(lineMoneyAtStake(line({ linePct: Number.NaN })), null)
  })

  it("an early-flight spike is projected at no more than twice the rest of the plan", () => {
    // Day 1: $500 against $10 expected (5000%). Not 49 × booked.
    const stake = lineMoneyAtStake(line({ spend: 500, expectedToDate: 10, linePct: 5_000 }))
    assert.equal(stake, 500 + 9_990 * 2 - 10_000)
  })
})

describe("compareIssues", () => {
  it("puts fix before watch, then larger money either way", () => {
    const issues = [
      lineIssue(line({ pace: "ahead", linePct: 112 }), AS_OF)!,
      lineIssue(line({ pace: "behind", linePct: 90.5, perDayLeft: 340 }), AS_OF)!,
      lineIssue(line({ pace: "over_pacing", linePct: 130 }), AS_OF)!,
    ].sort(compareIssues)
    assert.deepEqual(issues.map((i) => i.kind), ["over_pacing", "behind", "ahead"])
  })
})

describe("kpiChipsForLine (Q154)", () => {
  it("keeps plan targets when any are saved", () => {
    assert.deepEqual(kpiChipsForLine(line({ kpis: [offCpc] })), [offCpc])
  })

  it("falls back to the buy type's rates marked no target", () => {
    const cpm = kpiChipsForLine(line())
    assert.deepEqual(cpm.map((k) => k.label), ["CPM", "CTR"])
    assert.ok(cpm.every((k) => k.status === "no-target"))
    assert.deepEqual(kpiChipsForLine(line({ buyType: "CPC" })).map((k) => k.label), ["CPC", "CTR"])
    assert.deepEqual(
      kpiChipsForLine(line({ buyType: "CPV", views: 1000, spend: 40, impressions: 4000 })).map((k) => [k.label, k.delivered]),
      [["CPV", "$0.04"], ["View-through rate", "25.00%"]],
    )
  })
})

describe("oneCardPerLine", () => {
  it("drops the direct copy of a fixed-cost line that a platform card already has", async () => {
    const { oneCardPerLine } = await import("../buildLineCards.js")
    const direct = line({ channel: "direct", lineItemId: "KRUSTY003SM1" })
    const social = line({ channel: "social" })
    const onlyDirect = line({ channel: "direct", lineItemId: "krusty003dd1" })
    assert.deepEqual(oneCardPerLine([direct, social, onlyDirect]), [social, onlyDirect])
  })
})
