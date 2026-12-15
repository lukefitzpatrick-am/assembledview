import assert from "node:assert/strict"
import test from "node:test"

import type { MyListItem } from "../../ava/inbox/myList.js"
import type { LineCardModel } from "../../pacing/channel/lineCardTypes.js"
import { plannedBarsFromClientMonths } from "../homeBrief.js"
import type { MyMeeting } from "../../ava/inbox/graphRead.js"
import { bucketMyList } from "../../ava/inbox/myList.js"
import {
  bucketMeetings,
  campaignElapsed,
  clientSpendChart,
  clientSpendCsvRows,
  groupStarts,
  homeBrief,
  homeCampaignLists,
  homeDayLabel,
  OTHER_CLIENTS,
  plannedThisMonth,
  splitLanes,
  summarisePacing,
  trendBars,
} from "../homeLanes.js"

const item = (over: Partial<MyListItem>): MyListItem => ({ key: "k", source: "task", title: "T", note: null, date: null, client: null, href: null, ...over })
const start = (mba: string, line: string, date: string, followed = false): MyListItem =>
  item({ key: `start:${line}`, source: "start", date, client: "Krusty Krab", followed, href: `/mediaplans/mba/${mba}/trafficking`, start: { mba, campaign: `Campaign ${mba}`, line, what: "Meta Social" } })

test("splitLanes sends every to-do (tasks, meeting action items, mail, Teams, calendar asks) to Tasks and starts to Activity starting, filtered by Mine", () => {
  const lanes = splitLanes(
    {
      today: [item({ key: "a", source: "task" }), item({ key: "b", source: "calendar" })],
      thisWeek: [item({ key: "c", source: "mail" }), item({ key: "d", source: "teams" }), item({ key: "e", source: "meeting" })],
      later: [start("krusty003", "krusty003sm1", "2026-12-21"), start("krusty004", "krusty004sm1", "2026-12-21")],
    },
    (mba) => mba === "krusty003",
  )
  assert.deepEqual(lanes.tasks.today.map((i) => i.key), ["a", "b"])
  assert.deepEqual(lanes.tasks.thisWeek.map((i) => i.key), ["c", "d", "e"])
  assert.deepEqual(lanes.starts.later.map((i) => i.start?.mba), ["krusty003"])
})

test("bucketMyList puts a task with no due date in Later, a suggestion with no date in this week", () => {
  const b = bucketMyList([item({ key: "t", source: "task" }), item({ key: "m", source: "mail" })], "2026-12-09")
  assert.deepEqual([b.thisWeek.map((i) => i.key), b.later.map((i) => i.key)], [["m"], ["t"]])
})

test("bucketMeetings: today, the rest of the week to Sunday, then later, in start order", () => {
  const m = (title: string, day: string, at: string): MyMeeting => ({ title, startsAt: at, endsAt: null, day, allDay: false, online: false, organizer: "", link: null })
  const b = bucketMeetings(
    [m("Late", "2026-12-09", "2026-12-09T05:00:00Z"), m("Early", "2026-12-09", "2026-12-08T22:30:00Z"), m("Fri", "2026-12-11", "2026-12-11T00:00:00Z"), m("Mon", "2026-12-14", "2026-12-14T00:00:00Z"), m("Gone", "2026-12-08", "2026-12-07T23:00:00Z")],
    "2026-12-09",
  )
  assert.deepEqual([b.today.map((x) => x.title), b.thisWeek.map((x) => x.title), b.later.map((x) => x.title)], [["Early", "Late"], ["Fri"], ["Mon"]])
  const leave: MyMeeting = { ...m("Leave", "2026-12-07", "2026-12-07T00:00:00Z"), allDay: true, endsAt: "2026-12-12T00:00:00Z" }
  const ended: MyMeeting = { ...m("Ended", "2026-12-07", "2026-12-07T00:00:00Z"), allDay: true, endsAt: "2026-12-09T00:00:00Z" }
  const allDayToday: MyMeeting = { ...m("Offsite", "2026-12-09", "2026-12-09T00:00:00Z"), allDay: true }
  const b2 = bucketMeetings([m("Early", "2026-12-09", "2026-12-08T22:30:00Z"), allDayToday, leave, ended], "2026-12-09")
  assert.deepEqual(b2.today.map((x) => x.title), ["Leave", "Offsite", "Early"])
})

test("homeCampaignLists: live needs a counting status and today's dates; due to start is the next 10 days, not cancelled; Mine filters", () => {
  const row = (mba: string, status: string, start: string, end: string) => ({ mba_number: mba, campaign_name: `C ${mba}`, mp_client_name: "Krusty Krab", campaign_status: status, campaign_start_date: start, campaign_end_date: end, version_number: 2 })
  const rows = [
    row("krusty001", "Booked", "2026-12-01", "2026-12-31"),
    row("krusty002", "Draft", "2026-12-01", "2026-12-31"),
    row("krusty003", "Approved", "2026-12-15", "2027-01-15"),
    row("krusty004", "Cancelled", "2026-12-12", "2027-01-15"),
    row("krusty005", "Booked", "2027-02-01", "2027-03-01"),
  ]
  const all = homeCampaignLists(rows, "2026-12-09")
  assert.deepEqual(all.live.map((c) => c.mba), ["krusty001"])
  assert.deepEqual(all.dueToStart.map((c) => c.mba), ["krusty003"])
  assert.equal(all.live[0]!.href, "/mediaplans/mba/krusty001/edit?version=2")
  assert.deepEqual(homeCampaignLists(rows, "2026-12-09", (m) => m === "krusty003").live, [])
  // A published plan with a newer draft on top is still live.
  assert.deepEqual(homeCampaignLists([{ ...row("krusty006", "Draft", "2026-12-01", "2026-12-31"), published_version_id: 41 }], "2026-12-09").live.map((c) => c.mba), ["krusty006"])
})

test("clientSpendChart: biggest seven clients get their own series, the rest stack as Other; Mine keeps its clients only", () => {
  const clients = ["A", "B", "C", "D", "E", "F", "G", "H", "I"]
  const rows = [{ month: "Jul", data: clients.map((c, i) => ({ client: c, amount: 100 - i })) }, { month: "Aug", data: [{ client: "A", amount: 5 }] }]
  const all = clientSpendChart(rows, null)
  assert.deepEqual(all.series.map((s) => s.label), ["A", "B", "C", "D", "E", "F", "G", OTHER_CLIENTS])
  assert.equal(all.data[0]!.c7, 93 + 92)
  assert.equal(all.data[1]!.c0, 5)
  assert.equal(all.total, clients.reduce((n, _, i) => n + 100 - i, 0) + 5)
  const mine = clientSpendChart(rows, new Set(["b", "i"]))
  assert.deepEqual(mine.series.map((s) => s.label), ["B", "I"])
  assert.deepEqual(mine.data[1], { month: "Aug", c0: 0, c1: 0 })
})

test("clientSpendCsvRows: every client gets a column (no Other), plus a Total; Mine keeps its clients only", () => {
  const clients = ["A", "B", "C", "D", "E", "F", "G", "H", "I"]
  const rows = [{ month: "Jul", data: clients.map((c, i) => ({ client: c, amount: 100.004 - i })) }, { month: "Aug", data: [{ client: "A", amount: 5 }] }]
  const all = clientSpendCsvRows(rows, null)
  assert.deepEqual(all.columns, ["Month", ...clients, "Total"])
  assert.equal(all.rows[0]!.I, 92)
  assert.equal(all.rows[1]!.Total, 5)
  const mine = clientSpendCsvRows(rows, new Set(["b"]))
  assert.deepEqual(mine.columns, ["Month", "B", "Total"])
  assert.deepEqual(mine.rows[0], { Month: "Jul", B: 99, Total: 99 })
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
  assert.match(text, /Two meetings on your calendar today\./)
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

test("trendBars: up to six months ending with the month in progress", () => {
  const months = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb"]
  const bars = months.map((month, i) => ({ month, planned: i, inProgress: month === "Feb" }))
  assert.deepEqual(trendBars(bars).map((b) => b.month), ["Sep", "Oct", "Nov", "Dec", "Jan", "Feb"])
  assert.deepEqual(trendBars(bars.slice(0, 2).map((b, i) => ({ ...b, inProgress: i === 1 }))).map((b) => b.month), ["Jul", "Aug"])
  assert.deepEqual(trendBars(bars.map((b) => ({ ...b, inProgress: false }))), [])
  assert.deepEqual(trendBars(bars).map((b) => b.height), [2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7, 1])
})

test("campaignElapsed: share of the campaign's days gone, capped 0 to 1, null on bad dates", () => {
  assert.equal(campaignElapsed("2026-12-01", "2026-12-10", "2026-12-05"), 0.5)
  assert.equal(campaignElapsed("2026-12-01", "2026-12-10", "2026-11-20"), 0)
  assert.equal(campaignElapsed("2026-12-01", "2026-12-10", "2027-01-20"), 1)
  assert.equal(campaignElapsed("2026-12-01", "2026-12-01", "2026-12-01"), 1)
  assert.equal(campaignElapsed("", "2026-12-10", "2026-12-05"), null)
  assert.equal(campaignElapsed("2026-12-10", "2026-12-01", "2026-12-05"), null)
})
