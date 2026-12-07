/**
 * C-187 (1), Luke 7 Dec 2026 (Q101): an ad serving CPV line paces on views
 * delivered against views booked. Impressions stay on the row as a second figure.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { lineCardFromAdServing } from "@/lib/pacing/channel/lineCardModel"
import { lineTimePct } from "@/lib/pacing/channel/lineCardPace"
import { composeAdServingPacingRows } from "@/lib/pacing/ad-serving/composeAdServingPacingRows"
import { bookedDeliverablesFromRow } from "@/lib/pacing/ad-serving/resolveLiveAdServingLineItems"
import type { AdServingPacingCampaignRow } from "@/lib/pacing/ad-serving/types"
import type { PacingFactRow } from "@/lib/snowflake/pacing-fact"

import { adServingFixture } from "../../channel/__tests__/fixtures.js"

const BURST = { index: 0, startDate: "2026-11-01", endDate: "2026-11-30", budget: 7_000, buyAmount: 0.07, calculatedValue: 100_000 }

describe("C-187 (1) bookedDeliverablesFromRow", () => {
  const bursts = JSON.stringify([{ startDate: "2026-11-01", endDate: "2026-11-30", budget: "7000", buyAmount: "0.07", calculatedValue: 100_000 }])

  it("a CPV line books views, not impressions", () => {
    const b = bookedDeliverablesFromRow({ buy_type: "CPV", bursts_json: bursts })
    assert.equal(b.impressions, 0)
    assert.equal(b.clicks, 0)
    assert.ok(b.views > 0)
  })

  it("CPM and CPC are unchanged and book no views", () => {
    const cpm = bookedDeliverablesFromRow({ buy_type: "cpm", bursts_json: bursts })
    const cpc = bookedDeliverablesFromRow({ buy_type: "cpc", bursts_json: bursts })
    assert.equal(cpm.views, 0)
    assert.ok(cpm.impressions > 0)
    assert.equal(cpc.views, 0)
    assert.ok(cpc.clicks > 0)
  })
})

function cpvRow(overrides: Partial<AdServingPacingCampaignRow> = {}): AdServingPacingCampaignRow {
  return adServingFixture({
    lineItemId: "penfold020dv2",
    buyType: "cpv",
    lineItemStartDate: BURST.startDate,
    lineItemEndDate: BURST.endDate,
    totalBursts: 1,
    bursts: [BURST],
    currentBurstIndex: 0,
    currentBurst: BURST,
    plannedImpressions: 0,
    plannedViews: 100_000,
    impressions: 0,
    clicks: 0,
    videoCompletes: 0,
    deliverableActual: 0,
    deliverableTarget: 100_000,
    deliverableKind: "views",
    ...overrides,
  })
}

function fact(day: string, impressions: number, views: number): PacingFactRow {
  return {
    CHANNEL: "ad-serving",
    DATE_DAY: day,
    LINE_ITEM_ID: "penfold020dv2",
    ENTITY_NAME: null,
    ENTITY_ID: null,
    CAMPAIGN_NAME: null,
    AMOUNT_SPENT: 0,
    IMPRESSIONS: impressions,
    CLICKS: 0,
    RESULTS: 0,
    VIDEO_3S_VIEWS: views,
    MAX_FIVETRAN_SYNCED_AT: null,
    UPDATED_AT: null,
  }
}

describe("C-187 (1) composeAdServingPacingRows on a CPV line", () => {
  it("progress is views over booked views; impressions are kept", () => {
    const [row] = composeAdServingPacingRows({
      planRows: [cpvRow()],
      facts: [fact("2026-11-02", 60_000, 20_000), fact("2026-11-03", 40_000, 10_000)],
      lineTotalStart: BURST.startDate,
      countTo: "2026-11-15",
    })
    assert.equal(row!.impressions, 100_000)
    assert.equal(row!.deliverableActual, 30_000)
    assert.equal(row!.deliverableProgress, 0.3)
  })

  it("burstDelivery counts views per burst when the current-burst switch is on", () => {
    const [row] = composeAdServingPacingRows({
      planRows: [cpvRow()],
      facts: [fact("2026-11-02", 60_000, 20_000)],
      lineTotalStart: BURST.startDate,
      countTo: "2026-11-15",
      currentBurstPace: true,
    })
    assert.deepEqual(row!.burstDelivery, [{ impressions: 60_000, clicks: 0, views: 20_000 }])
  })
})

describe("C-187 (1) lineCardFromAdServing on a CPV line", () => {
  const asOf = "2026-11-16"

  it("paces views against booked views, not impressions", () => {
    const model = lineCardFromAdServing(cpvRow({ impressions: 100_000, videoCompletes: 30_000, deliverableActual: 30_000 }), asOf)
    const expected = (30_000 / (100_000 * (lineTimePct(BURST.startDate, BURST.endDate, asOf) / 100))) * 100
    assert.ok(Math.abs(model.linePct - expected) < 1e-9)
    assert.equal(model.remainingLine, 70_000)
    assert.equal(model.impressions, 100_000)
    assert.equal(model.views, 30_000)
  })

  it("a CPM line still paces on impressions", () => {
    const model = lineCardFromAdServing(
      cpvRow({ buyType: "cpm", deliverableKind: "impressions", plannedViews: 0, plannedImpressions: 100_000, impressions: 30_000, videoCompletes: 99_000 }),
      asOf,
    )
    const expected = (30_000 / (100_000 * (lineTimePct(BURST.startDate, BURST.endDate, asOf) / 100))) * 100
    assert.ok(Math.abs(model.linePct - expected) < 1e-9)
  })
})
