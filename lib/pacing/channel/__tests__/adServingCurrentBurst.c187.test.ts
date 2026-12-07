/**
 * C-187 (2), Luke 29 Nov 2026 "current burst": a multi-burst ad serving line
 * card paces on its current burst when `burstDelivery` is set (switch
 * `ad_serving_current_burst_pace` on). Split-year fixture shaped like
 * TRWICO001: half the target in burst 1, a gap to March.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { composeAdServingPacingRows } from "@/lib/pacing/ad-serving/composeAdServingPacingRows"
import type { AdServingPacingCampaignRow } from "@/lib/pacing/ad-serving/types"
import type { PacingFactRow } from "@/lib/snowflake/pacing-fact"

import { adServingPaceBurstIndex, lineCardFromAdServing } from "../lineCardModel.js"
import { lineTimePct } from "../lineCardPace.js"
import { adServingFixture } from "./fixtures.js"

const B1 = { index: 0, startDate: "2026-10-15", endDate: "2026-12-31", budget: 5_000, buyAmount: 0.1, calculatedValue: 50_000 }
const B2 = { index: 1, startDate: "2027-03-01", endDate: "2027-04-30", budget: 5_000, buyAmount: 0.1, calculatedValue: 50_000 }

function splitFlight(overrides: Partial<AdServingPacingCampaignRow> = {}): AdServingPacingCampaignRow {
  return adServingFixture({
    lineItemId: "trwico001dv2",
    lineItemStartDate: B1.startDate,
    lineItemEndDate: B2.endDate,
    totalBursts: 2,
    bursts: [B1, B2],
    currentBurstIndex: 0,
    currentBurst: B1,
    plannedImpressions: 100_000,
    impressions: 30_000,
    clicks: 0,
    deliverableActual: 30_000,
    deliverableTarget: 100_000,
    deliverableKind: "impressions",
    ...overrides,
  })
}

const NOW = "2026-11-29"

describe("C-187 adServingPaceBurstIndex", () => {
  it("picks the burst holding the day, else the last finished, else the first", () => {
    assert.equal(adServingPaceBurstIndex([B1, B2], NOW), 0)
    assert.equal(adServingPaceBurstIndex([B1, B2], "2027-03-10"), 1)
    assert.equal(adServingPaceBurstIndex([B1, B2], "2027-01-15"), 0)
    assert.equal(adServingPaceBurstIndex([B1, B2], "2027-06-01"), 1)
    assert.equal(adServingPaceBurstIndex([B1, B2], "2026-10-01"), 0)
    assert.equal(adServingPaceBurstIndex([], NOW), null)
  })
})

describe("C-187 lineCardFromAdServing on a split-year flight", () => {
  it("switch off (no burstDelivery): straight line over the whole flight reads Over-pacing, as before", () => {
    const model = lineCardFromAdServing(splitFlight(), NOW)
    const expected = (30_000 / (100_000 * (lineTimePct(B1.startDate, B2.endDate, NOW) / 100))) * 100
    assert.ok(Math.abs(model.linePct - expected) < 1e-9)
    assert.ok(model.linePct > 115)
    assert.equal(model.pace, "over_pacing")
  })

  it("switch on: paces on burst 1 with burst 1 delivery and reads on track", () => {
    const model = lineCardFromAdServing(
      splitFlight({ burstDelivery: [{ impressions: 30_000, clicks: 0 }, { impressions: 0, clicks: 0 }] }),
      NOW,
    )
    const burstTime = lineTimePct(B1.startDate, B1.endDate, NOW)
    const expected = (30_000 / (50_000 * (burstTime / 100))) * 100
    assert.ok(Math.abs(model.linePct - expected) < 1e-9)
    assert.ok(model.linePct > 90 && model.linePct < 110)
    assert.equal(model.pace, "on_track")
    assert.equal(model.burstPct, model.linePct)
    // Time elapsed stays the whole line.
    assert.equal(model.timePct, lineTimePct(B1.startDate, B2.endDate, NOW))
  })

  it("switch on, between bursts: paces on the finished burst 1 at full time", () => {
    const model = lineCardFromAdServing(
      splitFlight({
        currentBurstIndex: null,
        currentBurst: null,
        impressions: 48_000,
        burstDelivery: [{ impressions: 48_000, clicks: 0 }, { impressions: 0, clicks: 0 }],
      }),
      "2027-01-15",
    )
    assert.ok(Math.abs(model.linePct - 96) < 1e-9)
    assert.equal(model.burstPct, model.linePct)
    assert.equal(model.burstStart, B1.startDate)
    assert.equal(model.pace, "on_track")
  })

  it("switch on, in burst 2: counts only burst 2 delivery", () => {
    const asOf = "2027-03-31"
    const model = lineCardFromAdServing(
      splitFlight({
        currentBurstIndex: 1,
        currentBurst: B2,
        impressions: 75_000,
        burstDelivery: [{ impressions: 50_000, clicks: 0 }, { impressions: 25_000, clicks: 0 }],
      }),
      asOf,
    )
    const expected = (25_000 / (50_000 * (lineTimePct(B2.startDate, B2.endDate, asOf) / 100))) * 100
    assert.ok(Math.abs(model.linePct - expected) < 1e-9)
  })

  it("switch on, before the first burst: no data", () => {
    const model = lineCardFromAdServing(
      splitFlight({ currentBurstIndex: null, currentBurst: null, burstDelivery: [{ impressions: 0, clicks: 0 }, { impressions: 0, clicks: 0 }] }),
      "2026-10-01",
    )
    assert.equal(model.pace, "no_data")
  })

  it("a single-burst line is unchanged with burstDelivery set", () => {
    const one = { ...B1, endDate: "2027-04-30", calculatedValue: 100_000 }
    const base = splitFlight({ totalBursts: 1, bursts: [one], currentBurst: one })
    const off = lineCardFromAdServing(base, NOW)
    const on = lineCardFromAdServing({ ...base, burstDelivery: [{ impressions: 30_000, clicks: 0 }] }, NOW)
    assert.deepEqual(on, off)
  })
})

function fact(day: string, impressions: number, clicks = 0): PacingFactRow {
  return {
    CHANNEL: "ad-serving",
    DATE_DAY: day,
    LINE_ITEM_ID: "trwico001dv2",
    ENTITY_NAME: null,
    ENTITY_ID: null,
    CAMPAIGN_NAME: null,
    AMOUNT_SPENT: 0,
    IMPRESSIONS: impressions,
    CLICKS: clicks,
    RESULTS: 0,
    VIDEO_3S_VIEWS: 0,
    MAX_FIVETRAN_SYNCED_AT: null,
    UPDATED_AT: null,
  }
}

describe("C-187 composeAdServingPacingRows burstDelivery", () => {
  const facts = [fact("2026-10-20", 10_000, 5), fact("2026-12-31", 2_000), fact("2027-01-10", 700), fact("2027-03-05", 4_000, 2)]

  it("off: no burstDelivery, counts as before", () => {
    const [row] = composeAdServingPacingRows({
      planRows: [splitFlight({ impressions: 0, clicks: 0 })],
      facts,
      lineTotalStart: B1.startDate,
      countTo: "2027-03-10",
    })
    assert.equal(row!.burstDelivery, undefined)
    assert.equal(row!.impressions, 16_700)
  })

  it("on: counts each burst's own days, to the count-to day; gap days count to neither", () => {
    const [row] = composeAdServingPacingRows({
      planRows: [splitFlight({ impressions: 0, clicks: 0 })],
      facts,
      lineTotalStart: B1.startDate,
      countTo: "2027-03-10",
      currentBurstPace: true,
    })
    assert.deepEqual(row!.burstDelivery, [
      { impressions: 12_000, clicks: 5, views: 0 },
      { impressions: 4_000, clicks: 2, views: 0 },
    ])
    assert.equal(row!.impressions, 16_700)

    const [early] = composeAdServingPacingRows({
      planRows: [splitFlight({ impressions: 0, clicks: 0 })],
      facts,
      lineTotalStart: B1.startDate,
      countTo: "2026-11-28",
      currentBurstPace: true,
    })
    assert.deepEqual(early!.burstDelivery, [
      { impressions: 10_000, clicks: 5, views: 0 },
      { impressions: 0, clicks: 0, views: 0 },
    ])
  })
})
