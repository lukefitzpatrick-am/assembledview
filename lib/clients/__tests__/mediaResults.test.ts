import assert from "node:assert/strict"
import test from "node:test"

import {
  channelOfMediaType,
  channelSpendByMonth,
  channelTable,
  monthKeysForRange,
  resultsChartRows,
  trafficChannelOf,
  whatMoved,
} from "@/lib/clients/mediaResults"

test("channelOfMediaType groups plan media types into Pacing's channels", () => {
  assert.equal(channelOfMediaType("Search"), "Search")
  assert.equal(channelOfMediaType("Social Media"), "Social")
  assert.equal(channelOfMediaType("Influencers"), "Social")
  assert.equal(channelOfMediaType("Prog display"), "Programmatic")
  assert.equal(channelOfMediaType("Programmatic BVOD"), "Programmatic")
  assert.equal(channelOfMediaType("Digital Display"), "Direct digital")
  assert.equal(channelOfMediaType("BVOD"), "Direct digital")
  assert.equal(channelOfMediaType("Television"), "Other media")
  assert.equal(channelOfMediaType("Unspecified"), "Other media")
})

test("trafficChannelOf maps GA4 source and medium by tagging only", () => {
  assert.equal(trafficChannelOf("google", "cpc"), "Search")
  assert.equal(trafficChannelOf("bing", "cpc"), "Search")
  assert.equal(trafficChannelOf("facebook", "cpc"), "Social")
  assert.equal(trafficChannelOf("ig", "paid"), "Social")
  assert.equal(trafficChannelOf("anything", "paid_social"), "Social")
  assert.equal(trafficChannelOf("dv360", "display"), "Programmatic")
  assert.equal(trafficChannelOf("trade desk", "cpm"), "Programmatic")
  assert.equal(trafficChannelOf("news site", "display_direct"), "Direct digital")
  assert.equal(trafficChannelOf("google", "organic"), "Organic and other")
  assert.equal(trafficChannelOf("(direct)", "(none)"), "Organic and other")
  assert.equal(trafficChannelOf("facebook", "referral"), "Organic and other")
  assert.equal(trafficChannelOf(null, null), "Organic and other")
})

test("monthKeysForRange lists every month of an Australian financial year", () => {
  const keys = monthKeysForRange("2026-07-01", "2027-06-30")
  assert.equal(keys.length, 12)
  assert.equal(keys[0], "2026-07-01")
  assert.equal(keys[11], "2027-06-01")
})

test("channelSpendByMonth lines buckets up with range months and sums channels", () => {
  const rows = channelSpendByMonth(
    [
      { data: [{ mediaType: "Search", amount: 100 }, { mediaType: "Social Media", amount: 50 }, { mediaType: "Prog video", amount: 20 }] },
      { data: [{ mediaType: "Search", amount: 80 }, { mediaType: "Influencers", amount: 10 }] },
    ],
    "2026-11-01",
    "2026-12-31",
  )
  assert.deepEqual(rows.map((row) => [row.month, row.Search, row.Social, row.Programmatic]), [
    ["2026-11-01", 100, 50, 20],
    ["2026-12-01", 80, 10, 0],
  ])
})

test("results rows, channel table and What moved agree", () => {
  const spend = channelSpendByMonth(
    [
      { data: [{ mediaType: "Search", amount: 11000 }, { mediaType: "Social Media", amount: 13000 }] },
      { data: [{ mediaType: "Search", amount: 11000 }, { mediaType: "Social Media", amount: 8000 }] },
    ],
    "2026-10-01",
    "2026-11-30",
  )
  const results = {
    label: "Enquiries",
    kind: "kpi" as const,
    months: [
      { month: "2026-10-01", actual: 300, target: 450 },
      { month: "2026-11-01", actual: 380, target: 450 },
    ],
  }
  const chart = resultsChartRows(spend, results)
  assert.equal(chart[0].costPer, 80)
  assert.equal(chart[1].costPer, 50)

  const traffic = [
    { month: "2026-10-01", channel: "Social" as const, sessions: 1000, keyEvents: 50 },
    { month: "2026-11-01", channel: "Social" as const, sessions: 690, keyEvents: 40 },
    { month: "2026-11-01", channel: "Organic and other" as const, sessions: 2000, keyEvents: 30 },
  ]
  const table = channelTable(spend[1], traffic, "2026-11-01")
  assert.deepEqual(table.map((row) => [row.channel, row.spend, row.sessions, row.costPer]), [
    ["Search", 11000, 0, null],
    ["Social", 8000, 690, 200],
    ["Organic and other", null, 2000, null],
  ])

  const notes = whatMoved({
    month: "2026-11-01",
    spend,
    chart,
    resultLabel: "Enquiries",
    unit: "lead",
    traffic,
    formatMoney: (n) => `$${Math.round(n)}`,
    monthName: () => "November",
  })
  assert.deepEqual(notes, [
    "November: 380 enquiries, below the 450 target.",
    "Cost per lead fell from $80 to $50.",
    "Social planned media fell 38% on the month before. Social sessions fell 31%.",
  ])
})
