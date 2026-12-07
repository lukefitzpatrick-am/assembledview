import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { rowBelongsToPlan, unmatchedDeliveryForPlan } from "../planUnmatchedDelivery"
import type { UnmappedDeliveryRow } from "../unmappedDelivery"

function row(over: Partial<UnmappedDeliveryRow>): UnmappedDeliveryRow {
  return {
    channel: "Social - Meta",
    platformEntityId: "1",
    name: "",
    campaignName: "",
    account: null,
    firstDate: "2026-12-01",
    lastDate: "2026-12-06",
    spend: 10,
    impressions: 100,
    currentLineItemId: null,
    suggestion: { kind: "rename", mba: null, lineItemId: null, action: "" },
    ...over,
  }
}

describe("D5: the Unmapped list for one plan", () => {
  it("matches the plan number in the name, any client code shape, any case", () => {
    assert.equal(rowBelongsToPlan(row({ name: "fbig-x-PENFOLD020SM1 - Copy" }), "penfold020"), true)
    assert.equal(rowBelongsToPlan(row({ name: "m1traf_radio_m1traf001ra4" }), "M1TRAF001"), true)
    assert.equal(rowBelongsToPlan(row({ campaignName: "IWD2026001 | display" }), "iwd2026001"), true)
  })
  it("matches on the suggestion or the current id", () => {
    assert.equal(rowBelongsToPlan(row({ suggestion: { kind: "relabel", mba: "boss010", lineItemId: "boss010sm1", action: "" } }), "boss010"), true)
    assert.equal(rowBelongsToPlan(row({ currentLineItemId: "boss010sm9" }), "boss010"), true)
  })
  it("never matches another plan of the same client, or a longer code that ends the same", () => {
    assert.equal(rowBelongsToPlan(row({ name: "boss011sm1" }), "boss010"), false)
    assert.equal(rowBelongsToPlan(row({ name: "gogolf001pd1" }), "golf001"), false)
    assert.equal(rowBelongsToPlan(row({ name: "anything" }), ""), false)
  })
  it("shows rows unmatched 2 days or more, biggest spend first", () => {
    const rows = [
      row({ platformEntityId: "a", name: "boss010sm1-v2", firstDate: "2026-12-06", spend: 50 }),
      row({ platformEntityId: "b", name: "boss010sm2-v2", firstDate: "2026-12-05", spend: 5 }),
      row({ platformEntityId: "c", name: "boss010sm3-v2", firstDate: "2026-12-01", spend: 30 }),
      row({ platformEntityId: "d", name: "golf001sm1", firstDate: "2026-11-01", spend: 99 }),
    ]
    assert.deepEqual(unmatchedDeliveryForPlan(rows, "boss010", "2026-12-07").map((r) => r.platformEntityId), ["c", "b"])
  })
})
