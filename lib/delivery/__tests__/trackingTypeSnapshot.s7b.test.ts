/**
 * S7 part 2 (C-390): loadDeliverySnapshot follows a line's own tracking type
 * with `pacing_reads_tracking_type` on (Ava's delivery snapshot, the campaign report).
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"
import { classifySocialPacingPlatform } from "../../pacing/social/classifySocialPacingPlatform.js"

const skip = mockModuleSkip()

if (supportsMockModule()) {
  await mock.module!("@/lib/delivery/deliveryFlags.server", {
    namedExports: {
      readDeliveryFlags: async () => ({
        packageNoUnitTarget: false,
        fixedCostReportNet: false,
        fixedCostFromDate: false,
        oneNetMedia: false,
        pacingReadsTrackingType: false,
        pacedLinesBasis: false,
      }),
    },
  })
  await mock.module!("@/lib/snowflake/pacing-service", {
    namedExports: {
      getCampaignPacingData: async (_mba: string, ids: string[]) =>
        ids.includes("m1dd1")
          ? [
              {
                channel: "ad-serving",
                dateDay: "2026-10-05",
                lineItemId: "m1dd1",
                amountSpent: 0,
                impressions: 2000,
                clicks: 0,
                results: 0,
                video3sViews: 0,
              },
            ]
          : [],
    },
  })
  await mock.module!("@/lib/snowflake/search-pacing-service", {
    namedExports: { getSearchPacingData: async () => null },
  })
  await mock.module!("@/lib/pacing/direct/fetchDirectPacingRows", {
    namedExports: { queryDailyFacts: async () => [] },
  })
  await mock.module!("@/lib/pacing/social/resolveLiveSocialLineItems", {
    namedExports: { classifySocialPacingPlatform },
  })
}

const line = {
  line_item_id: "m1dd1",
  name: "Display",
  publisher: "Nine",
  buy_type: "cpm",
  media_plan_version: 77,
  bursts: [{ budget: "$3,100.00", startDate: "2026-10-01", endDate: "2026-10-31", buyAmount: "$10.00", calculatedValue: 310000 }],
}

const flags = (on: boolean) => ({
  packageNoUnitTarget: false,
  fixedCostReportNet: false,
  fixedCostFromDate: false,
  oneNetMedia: false,
  pacingReadsTrackingType: on,
  pacedLinesBasis: false,
})

async function snapshot(on: boolean, own: Record<string, string>) {
  const { loadDeliverySnapshot } = await import("../loadDeliverySnapshot.js")
  return loadDeliverySnapshot({
    mbaNumber: "m1",
    versionNumber: 1,
    lineItemsByChannel: {
      digitalDisplay: [
        { ...line, ...(own.m1dd1 ? { tracking_type: own.m1dd1 } : {}) },
        { ...line, line_item_id: "m1dd3", ...(own.m1dd3 ? { tracking_type: own.m1dd3 } : {}) },
      ],
    },
    feePctsByVersionId: { "77": { "digital-display": 0, "digital-video": 0, "digital-audio": 0, bvod: 0 } },
    deliveryFlags: flags(on),
    startDate: "2026-10-01",
    endDate: "2026-10-31",
  })
}

function groupOf(snap: Awaited<ReturnType<typeof snapshot>>, id: string): string | undefined {
  return snap.channels.find((ch) => ch.lines.some((l) => l.lineItemId === id))?.group
}

test("off: an own tracking type changes nothing", { skip }, async () => {
  const snap = await snapshot(false, { m1dd1: "assumed", m1dd3: "not_tracked" })
  assert.equal(groupOf(snap, "m1dd1"), "digital_display")
  assert.equal(groupOf(snap, "m1dd3"), "digital_display")
})

test("on: Assumed leaves the CM360 group for assumed spend, Not tracked leaves the snapshot", { skip }, async () => {
  const snap = await snapshot(true, { m1dd1: "assumed", m1dd3: "not_tracked" })
  assert.equal(groupOf(snap, "m1dd1"), "assumed_spend")
  const assumed = snap.channels.flatMap((ch) => ch.lines).find((l) => l.lineItemId === "m1dd1")
  assert.equal(assumed?.deliveryState, "assumed")
  assert.equal(assumed?.impressions, 0)
  assert.equal(groupOf(snap, "m1dd3"), undefined)
})

test("on: a line with no choice of its own reads as before", { skip }, async () => {
  const snap = await snapshot(true, {})
  assert.equal(groupOf(snap, "m1dd1"), "digital_display")
})
