import assert from "node:assert/strict"
import test from "node:test"

import type { MyListItem } from "../../ava/inbox/myList.js"
import type { LineCardModel } from "../../pacing/channel/lineCardTypes.js"
import { plannedBarsFromClientMonths } from "../homeBrief.js"
import { groupStarts, homeBrief, homeDayLabel, plannedThisMonth, splitLanes, summarisePacing } from "../homeLanes.js"

const item = (over: Partial<MyListItem>): MyListItem => ({ key: "k", source: "task", title: "T", note: null, date: null, client: null, href: null, ...over })
const start = (mba: string, line: string, date: string, followed = false): MyListItem =>
  item({ key: `start:${line}`, source: "start", date, client: "Krusty Krab", followed, href: `/mediaplans/mba/${mba}/trafficking`, start: { mba, campaign: `Campaign ${mba}`, line, what: "Meta Social" } })

test("splitLanes sends tasks, mail and Teams to Tasks; calendar and meeting follow-ups to Meetings; starts to Activity starting", () => {
  const lanes = splitLanes({
    today: [item({ key: "a", source: "task" }), item({ key: "b", source: "calendar" })],
    thisWeek: [item({ key: "c", source: "mail" }), item({ key: "d", source: "teams" }), item({ key: "e", source: "meeting" })],
    later: [start("krusty003", "krusty003sm1", "2026-12-21")],
  })
  assert.deepEqual(lanes.tasks.today.map((i) => i.key), ["a"])
  assert.deepEqual(lanes.tasks.thisWeek.map((i) => i.key), ["c", "d"])
  assert.deepEqual(lanes.meetings.today.map((i) => i.key), ["b"])
  assert.deepEqual(lanes.meetings.thisWeek.map((i) => i.key), ["e"])
  assert.equal(lanes.starts.later.length, 1)
})

test("groupStarts rolls lines up by day then campaign, followed first, then most lines", () => {
  const days = groupStarts([
    start("krusty004", "krusty004a", "2026-12-10"),
    start("krusty003", "krusty003a", "2026-12-10"),
    start("krusty003", "krusty003b", "2026-12-10"),
    start("krusty005", "krusty005a", "2026-12-10", true),
    start("krusty003", "krusty003c", "2026-12-14"),
  ])
  assert.deepEqual(days.map((d) => [d.day, d.lines]), [["2026-12-10", 4], ["2026-12-14", 1]])
  assert.deepEqual(days[0]!.campaigns.map((c) => [c.label, c.items.length, c.followed]), [
    ["Krusty Krab · Campaign krusty005", 1, true],
    ["Krusty Krab · Campaign krusty003", 2, false],
    ["Krusty Krab · Campaign krusty004", 1, false],
  ])
})

test("homeDayLabel reads Thu 10 Dec", () => {
  assert.equal(homeDayLabel("2026-12-10"), "Thu 10 Dec")
  assert.equal(homeDayLabel("soon"), "soon")
})

const line = (over: Partial<LineCardModel>): LineCardModel =>
  ({
    client: "Krusty Krab", campaignName: "Summer launch", mba: "krusty003", clientSlug: "krusty-krab", lineItemId: "krusty003sm1",
    platform: "Meta", pace: "on_track", kpiStatus: null, timePct: 50, linePct: 100, expectedToDate: 5000, burstPct: null,
    spend: 5000, budget: 10000, burstSpend: null, burstBudget: null, remainingLine: 5000, perDayLeft: null, perDayPlan: null,
    yesterday: 0, metrics: [], kpis: [], bursts: { index: null, total: 1, states: [] }, why: "", lineStart: "2026-12-01",
    lineEnd: "2026-12-31", targeting: "", spendMode: null, sourceState: "live", burstMonth: null, verificationOnly: false,
    channel: "social", buyType: null, fixedCost: false, impressions: null, clicks: null, ctr: null, cpc: null, cpm: null,
    conversions: null, views: null, remainingBurst: null, ...over,
  }) as unknown as LineCardModel

test("summarisePacing counts in-flight lines, leaves actioned issues out of the open list, and adds money at stake", () => {
  const lines = [
    line({}),
    line({ lineItemId: "b1", pace: "behind", linePct: 60, spend: 3000 }),
    line({ lineItemId: "b2", pace: "behind", linePct: 70, spend: 3500 }),
    line({ lineItemId: "x", ended: true, pace: "behind", linePct: 10 }),
  ]
  const marks = [{ id: 1, mbaNumber: "krusty003", lineItemId: "b2", issueKind: "behind" as const, actionedBy: "a", actionedByName: null, note: null, actionedOn: "2026-12-09", hiddenUntil: "2026-12-11" }]
  const p = summarisePacing(lines, "2026-12-08", marks, "2026-12-09")
  assert.equal(p.inFlight, 3)
  assert.equal(p.counts.behind, 2)
  assert.deepEqual(p.open.map((o) => o.line.lineItemId), ["b1"])
  assert.equal(p.atStake, Math.abs(p.open[0]!.issue.moneyAtStake ?? 0))
})

test("homeBrief names the worst line and overdue work, and the busiest start day", () => {
  const p = summarisePacing([line({ lineItemId: "b1", pace: "behind", linePct: 60, spend: 3000 })], "2026-12-08", [], "2026-12-09")
  const brief = homeBrief({
    pacing: p,
    overdue: [item({ title: "Send the flowchart", href: "/tasks/9", overdue: true })],
    meetingsToday: 2,
    startDays: groupStarts(["a", "b", "c", "d", "e"].map((l) => start("krusty005", l, "2026-12-14"))),
    lineHref: (l) => `/pacing/line/${l.lineItemId}`,
  })
  const text = brief.map((s) => s.map((x) => (typeof x === "string" ? x : `[${x.text}](${x.href})`)).join("")).join(" | ")
  assert.match(text, /^Two things need you today\. \[Meta on Summer launch]\(\/pacing\/line\/b1\) is behind, with about \$[\d,]+ at stake\. \[Send the flowchart]\(\/tasks\/9\) is overdue\./)
  assert.match(text, /Two meetings to prepare for today\./)
  assert.match(text, /Mon 14 Dec is busiest for starts: 5 lines, 5 on \[Krusty Krab · Campaign krusty005]/)
})

test("homeBrief counts every open pacing line, names the worst two and links the rest", () => {
  const lines = ["b1", "b2", "b3"].map((id, i) => line({ lineItemId: id, pace: "behind", linePct: 60 + i * 5, spend: 3000 }))
  const p = summarisePacing(lines, "2026-12-08", [], "2026-12-09")
  const brief = homeBrief({ pacing: p, overdue: [], meetingsToday: 0, startDays: [], lineHref: (l) => `/pacing/line/${l.lineItemId}` })
  const text = brief[0]!.map((x) => (typeof x === "string" ? x : `[${x.text}](${x.href})`)).join("")
  assert.match(text, /^Three things need you today\./)
  assert.match(text, /\[One more pacing line]\(\/pacing\) also needs action\.$/)
})

test("homeBrief says all clear when pacing loaded and nothing is overdue", () => {
  const p = summarisePacing([line({})], "2026-12-08", [], "2026-12-09")
  assert.deepEqual(homeBrief({ pacing: p, overdue: [], meetingsToday: 0, startDays: [], lineHref: () => "" }), [["Nothing is overdue and no pacing needs action."]])
})

test("plannedThisMonth compares with last month, and has no comparison in July", () => {
  const rows = [{ month: "Nov", data: [{ amount: 100000 }] }, { month: "Dec", data: [{ amount: 108000 }] }, { month: "Jul", data: [{ amount: 5 }] }]
  const dec = plannedThisMonth(plannedBarsFromClientMonths(rows, "2026-12-09"))!
  assert.deepEqual([dec.now.planned, dec.before?.month, dec.changePct], [108000, "Nov", 8])
  const jul = plannedThisMonth(plannedBarsFromClientMonths(rows, "2026-07-02"))!
  assert.deepEqual([jul.before, jul.changePct], [null, null])
})
