/**
 * C-41: a programmatic or social channel whose lines mix deliverable units
 * (Taboola clicks beside DV360 impressions) gets one deliverable card per
 * unit, each summed over its own lines. One unit: the single card as before.
 */
import "@/lib/testing/melbourneZone"
import assert from "node:assert/strict"
import test from "node:test"

import type { PacingRow } from "@/lib/snowflake/pacing-service"
import type { SocialLineItem } from "@/lib/delivery/social/socialChannelCompute"
import { buildProgrammaticDisplaySection } from "../programmaticDisplayAdapter"
import { buildSocialMetaSection } from "../socialMetaAdapter"
import { linesByDeliverableUnit } from "../linePace"

const START = "2026-03-01"
const END = "2026-03-31"

function row(overrides: Partial<PacingRow>): PacingRow {
  return {
    channel: "programmatic-display",
    dateDay: "2026-03-05",
    adsetName: null,
    entityName: null,
    campaignId: null,
    campaignName: null,
    adsetId: null,
    entityId: null,
    lineItemId: null,
    amountSpent: 0,
    impressions: 0,
    clicks: 0,
    results: 0,
    video3sViews: 0,
    maxFivetranSyncedAt: null,
    updatedAt: null,
    ...overrides,
  }
}

function progLine(id: string, platform: string, buyType: string, deliverables: number) {
  return {
    line_item_id: id,
    platform,
    buy_type: buyType,
    bursts: [{ start_date: START, end_date: END, budget_number: 1000, calculated_value_number: deliverables }],
  }
}

function display(lines: unknown[], rows: PacingRow[]) {
  const section = buildProgrammaticDisplaySection({
    progDisplayLineItems: lines,
    combinedRows: rows,
    campaignStart: START,
    campaignEnd: END,
    mbaNumber: "TEST001",
    filterRange: { start: null, end: null },
    kpiVersionNumber: 1,
    kpiTargets: undefined,
    lineItemTargets: undefined,
    pacingWindow: { asAtISO: "2026-03-15", campaignStartISO: START, campaignEndISO: END },
    lastSyncedAt: null,
    pacingAsAtISO: "2026-03-15",
  })
  assert.ok(section)
  return section
}

function metaLine(id: string, buyType: string, deliverables: number): SocialLineItem {
  return {
    line_item_id: id,
    platform: "Meta",
    buy_type: buyType,
    bursts: [
      { start_date: START, end_date: END, media_investment: 1000, deliverables, budget_number: 1000 },
    ],
  }
}

function meta(lines: SocialLineItem[], rows: PacingRow[]) {
  return buildSocialMetaSection({
    lineItems: lines,
    snowflakeRows: rows,
    campaignStart: START,
    campaignEnd: END,
    mbaNumber: "TEST001",
    kpiVersionNumber: 1,
    kpiTargets: undefined,
    lineItemTargets: new Map(),
    filterRange: { start: null, end: null },
    lastSyncedAt: null,
    pacingAsAtISO: "2026-03-15",
  })
}

test("linesByDeliverableUnit groups line indexes in first-seen order", () => {
  assert.deepEqual(linesByDeliverableUnit(["clicks", "impressions", "clicks"]), [
    { unit: "clicks", indexes: [0, 2] },
    { unit: "impressions", indexes: [1] },
  ])
  assert.deepEqual(linesByDeliverableUnit([]), [])
})

test("programmatic: Taboola clicks and DV360 impressions get a card each", () => {
  const section = display(
    [progLine("TEST001PD1", "taboola", "cpc", 1_000), progLine("TEST001PD2", "dv360", "cpm", 100_000)],
    [
      row({ lineItemId: "TEST001PD1", amountSpent: 30, impressions: 9_000, clicks: 200 }),
      row({ lineItemId: "TEST001PD2", amountSpent: 50, impressions: 40_000, clicks: 20 }),
    ],
  )
  const cards = section.aggregate.progressCards
  assert.deepEqual(
    cards.map((c) => c.title),
    ["Spend delivery", "Clicks delivery", "Impressions delivery"],
  )
  const [, clicks, impressions] = cards
  assert.equal(clicks!.plannedTotal, 1_000)
  assert.equal(clicks!.value, "200")
  assert.equal(impressions!.plannedTotal, 100_000)
  assert.equal(impressions!.value, "40,000")
})

test("social: Meta CPC clicks and CPM impressions get a card each", () => {
  const section = meta(
    [metaLine("TEST001SM1", "CPC", 2_000), metaLine("TEST001SM2", "CPM", 200_000)],
    [
      row({ channel: "meta", lineItemId: "TEST001SM1", adsetId: "a1", entityId: "a1", amountSpent: 30, impressions: 9_000, clicks: 300 }),
      row({ channel: "meta", lineItemId: "TEST001SM2", adsetId: "a2", entityId: "a2", amountSpent: 50, impressions: 50_000, clicks: 25 }),
    ],
  )
  const cards = section.aggregate.progressCards
  assert.deepEqual(
    cards.map((c) => c.title),
    ["Spend delivery", "Clicks delivery", "Impressions delivery"],
  )
  const [, clicks, impressions] = cards
  assert.equal(clicks!.plannedTotal, 2_000)
  assert.equal(clicks!.value, "300")
  assert.equal(impressions!.plannedTotal, 200_000)
  assert.equal(impressions!.value, "50,000")
})

test("one unit: still two cards, the deliverable card sums every line", () => {
  const prog = display(
    [progLine("TEST001PD1", "dv360", "cpm", 100_000), progLine("TEST001PD2", "dv360", "bonus", 50_000)],
    [
      row({ lineItemId: "TEST001PD1", amountSpent: 30, impressions: 9_000, clicks: 5 }),
      row({ lineItemId: "TEST001PD2", amountSpent: 0, impressions: 1_000, clicks: 1 }),
    ],
  )
  assert.equal(prog.aggregate.progressCards.length, 2)
  assert.equal(prog.aggregate.progressCards[1].title, "Impressions delivery")
  assert.equal(prog.aggregate.progressCards[1].plannedTotal, 150_000)
  assert.equal(prog.aggregate.progressCards[1].value, "10,000")

  const social = meta(
    [metaLine("TEST001SM1", "CPM", 100_000), metaLine("TEST001SM2", "CPM", 100_000)],
    [
      row({ channel: "meta", lineItemId: "TEST001SM1", adsetId: "a1", entityId: "a1", amountSpent: 30, impressions: 9_000, clicks: 5 }),
      row({ channel: "meta", lineItemId: "TEST001SM2", adsetId: "a2", entityId: "a2", amountSpent: 20, impressions: 6_000, clicks: 3 }),
    ],
  )
  assert.equal(social.aggregate.progressCards.length, 2)
  assert.equal(social.aggregate.progressCards[1].plannedTotal, 200_000)
  assert.equal(social.aggregate.progressCards[1].value, "15,000")
})

test("Q99: Avg delivery is a dash on a mixed-unit programmatic channel, a figure with one unit", () => {
  const avg = (section: ReturnType<typeof display>) =>
    section.aggregate.summaryChips.find((c) => c.label === "Avg delivery")?.value
  const mixed = display(
    [progLine("TEST001PD1", "taboola", "cpc", 1_000), progLine("TEST001PD2", "dv360", "cpm", 100_000)],
    [
      row({ lineItemId: "TEST001PD1", amountSpent: 30, impressions: 9_000, clicks: 200 }),
      row({ lineItemId: "TEST001PD2", amountSpent: 50, impressions: 40_000, clicks: 20 }),
    ],
  )
  assert.equal(avg(mixed), "—")
  const single = display(
    [progLine("TEST001PD1", "dv360", "cpm", 100_000)],
    [row({ lineItemId: "TEST001PD1", amountSpent: 30, impressions: 9_000, clicks: 5 })],
  )
  assert.notEqual(avg(single), "—")
})
