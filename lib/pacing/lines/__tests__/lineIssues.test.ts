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

const offCpc: LineCardKpi = { label: "CPC", delivered: "$2.34", target: "$1.80", source: "target", status: "off-target" }

describe("lineIssue", () => {
  it("on track with no KPI problem needs nobody", () => {
    assert.equal(lineIssue(line()), null)
  })

  it("behind is a fix item with money short and a daily budget to set", () => {
    const issue = lineIssue(line({ pace: "behind", linePct: 78, perDayLeft: 539 }))
    assert.equal(issue?.kind, "behind")
    assert.equal(issue?.urgency, "fix")
    assert.equal(issue?.moneyAtStake, -2_200)
    assert.match(issue!.what, /78% of expected/)
    assert.match(issue!.what, /\$2,200 short/)
    assert.equal(issue?.suggestion, "Raise the daily budget to about $540")
  })

  it("over pacing is a fix item with money over", () => {
    const issue = lineIssue(line({ pace: "over_pacing", linePct: 124, perDayLeft: 148 }))
    assert.equal(issue?.kind, "over_pacing")
    assert.equal(issue?.moneyAtStake, 2_400)
    assert.equal(issue?.suggestion, "Cap the daily budget at about $150")
  })

  it("ahead is a watch item", () => {
    assert.equal(lineIssue(line({ pace: "ahead", linePct: 112 }))?.urgency, "watch")
  })

  it("no delivery after the start is a fix item; booked is all at stake", () => {
    const issue = lineIssue(line({ pace: "no_data", spend: 0, linePct: 0, sourceState: "no_source" }))
    assert.equal(issue?.kind, "no_delivery")
    assert.equal(issue?.moneyAtStake, -10_000)
    assert.match(issue!.what, /No delivery has landed/)
  })

  it("not started and ended lines are left off", () => {
    assert.equal(lineIssue(line({ pace: "no_data", spend: 0, sourceState: "not_started" })), null)
    assert.equal(lineIssue(line({ pace: "behind", ended: true })), null)
  })

  it("an off-target KPI on a line on pace is a watch item naming the KPI", () => {
    const issue = lineIssue(line({ kpis: [offCpc] }))
    assert.equal(issue?.kind, "kpi_off")
    assert.equal(issue?.urgency, "watch")
    assert.match(issue!.what, /CPC is \$2\.34 against a \$1\.80 target/)
  })

  it("pace wins over a KPI problem on the same line", () => {
    assert.equal(lineIssue(line({ pace: "behind", linePct: 80, kpis: [offCpc] }))?.kind, "behind")
  })

  it("counts-only lines carry no money", () => {
    assert.equal(lineMoneyAtStake(line({ verificationOnly: true })), null)
  })
})

describe("compareIssues", () => {
  it("puts fix before watch, then larger money either way", () => {
    const issues = [
      lineIssue(line({ pace: "ahead", linePct: 112 }))!,
      lineIssue(line({ pace: "behind", linePct: 90.5, perDayLeft: 340 }))!,
      lineIssue(line({ pace: "over_pacing", linePct: 130 }))!,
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
    assert.deepEqual(kpiChipsForLine(line({ buyType: "CPV", views: 1000, spend: 40 })).map((k) => k.delivered), ["$0.04"])
  })
})
