import assert from "node:assert/strict"
import test from "node:test"

import { getChannelIcon } from "@/components/dashboard/delivery/channels/getChannelIcon"
import { channelCoverage, type ChannelCoverageBuckets } from "../channelCoverage"
import { lookupActiveDeliverySource } from "../deliverySourceMap"
import { resolveTrackingType } from "../trackingType"

function buckets(partial: Partial<ChannelCoverageBuckets>): ChannelCoverageBuckets {
  return {
    socialLineItems: [],
    searchLineItems: [],
    progDisplayLineItems: [],
    progVideoLineItems: [],
    progOohLineItems: [],
    digitalDisplayLineItems: [],
    digitalVideoLineItems: [],
    digitalAudioLineItems: [],
    bvodLineItems: [],
    ...partial,
  }
}

test("a Quantcast prog BVOD line gets its own Prog BVOD coverage row", () => {
  const entries = channelCoverage({
    buckets: buckets({
      progBvodLineItems: [{ line_item_id: "strmea001pb1", platform: "Quantcast - Direct" }],
    }),
    sections: [],
    todayISO: "2026-11-30",
  })
  const row = entries.find((e) => e.key.startsWith("programmatic-bvod"))
  assert.ok(row, JSON.stringify(entries.map((e) => e.key)))
  assert.match(row.label, /^Prog BVOD/)
})

test("a Listnr prog audio line reads CM360 (prog-only row)", () => {
  const entries = channelCoverage({
    buckets: buckets({
      progAudioLineItems: [{ line_item_id: "strmea001pa1", platform: "Listnr" }],
    }),
    sections: [],
    todayISO: "2026-11-30",
  })
  const row = entries.find((e) => e.key.startsWith("programmatic-audio"))
  assert.ok(row, JSON.stringify(entries.map((e) => e.key)))
  assert.match(row.label, /^Prog Audio/)
})

test("Listnr stays prog-only: a No Ad Serving digital audio line is still assumed", () => {
  assert.equal(resolveTrackingType("digi_audio", { publisher: "LiSTNR", no_adserving: true }), "assumed")
  assert.equal(resolveTrackingType("prog_audio", { platform: "Listnr", no_adserving: true }), "tracked")
  assert.equal(lookupActiveDeliverySource("listnr"), undefined)
  assert.equal(lookupActiveDeliverySource("listnr", undefined, "prog_audio")?.delivery_source, "cm360")
})

test("prog BVOD and audio sections have icons", () => {
  assert.ok(getChannelIcon("programmatic-bvod"))
  assert.ok(getChannelIcon("programmatic-audio"))
})
