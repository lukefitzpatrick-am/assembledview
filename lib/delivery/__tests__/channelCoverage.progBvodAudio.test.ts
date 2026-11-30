import assert from "node:assert/strict"
import test from "node:test"

import { getChannelIcon } from "@/components/dashboard/delivery/channels/getChannelIcon"
import { channelCoverage, type ChannelCoverageBuckets } from "../channelCoverage"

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

test("a prog audio line with no delivery source waits as Awaiting delivery", () => {
  const entries = channelCoverage({
    buckets: buckets({
      progAudioLineItems: [{ line_item_id: "strmea001pa1", platform: "Listnr" }],
    }),
    sections: [],
    todayISO: "2026-11-30",
  })
  assert.equal(entries.some((e) => e.key.startsWith("programmatic-audio")), false)
  assert.ok(entries.some((e) => e.key === "no-source"))
})

test("prog BVOD and audio sections have icons", () => {
  assert.ok(getChannelIcon("programmatic-bvod"))
  assert.ok(getChannelIcon("programmatic-audio"))
})
