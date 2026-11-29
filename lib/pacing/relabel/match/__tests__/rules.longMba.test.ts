import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { suggestUnmappedFix } from "@/lib/pacing/admin/unmappedDelivery"
import { buildMatchSuggestions, classifyMatch, type RawMatchEntity } from "@/lib/pacing/relabel/match/rules"

// NR2: the warehouse read penfold020pv1 as enfold020pv1 (3 to 6 letter MBA rule).
const LINE = {
  lineItemId: "penfold020pv1", mbaNumber: "penfold020", lineChannel: "prog_video",
  platform: "", buyType: "", startDate: "2026-11-01", endDate: "2026-12-31",
}
const misread: RawMatchEntity = {
  channel: "Programmatic - Video",
  platformEntityId: "md5-penfold-1",
  lineItemId: "enfold020pv1",
  name: "penfold-vintage_release-video-wine_lovers-penfold020pv1",
  campaignName: "Penfolds",
  firstDate: "2026-11-03",
  lastDate: "2026-11-20",
  spend: 1234.56,
  impressions: 98_000,
}

describe("a misread long-MBA id", () => {
  it("is on the client's plan and gets a high suggestion to the line its name carries", () => {
    const { entities, lines } = classifyMatch([misread], [LINE], ["penfold020"])
    assert.equal(entities[0]!.mbaNumber, "penfold020")
    assert.equal(entities[0]!.status, "not_on_plan")
    const [s] = buildMatchSuggestions(entities, lines)
    assert.equal(s?.kind, "high")
    assert.deepEqual(s?.targetLineIds, ["penfold020pv1"])
  })

  it("a deliberate relabel to another client's line stays with that client", () => {
    const relabelled = { ...misread, lineItemId: "boss010dd1" }
    const { entities } = classifyMatch([relabelled], [LINE], ["penfold020"])
    assert.equal(entities[0]!.mbaNumber, "boss010")
  })

  it("is offered as a relabel on the Unmapped list", () => {
    const s = suggestUnmappedFix(
      { ...misread, account: null, currentLineItemId: "enfold020pv1" },
      { lineIds: new Set(["penfold020pv1"]), mbas: new Set(["penfold020"]), linesByMba: new Map() },
    )
    assert.equal(s.kind, "relabel")
    assert.equal(s.lineItemId, "penfold020pv1")
    assert.equal(s.mba, "penfold020")
  })

  it("is not offered when the name carries two different published ids", () => {
    const s = suggestUnmappedFix(
      { ...misread, name: "penfold020pv1-penfold020pv2", account: null, currentLineItemId: null },
      { lineIds: new Set(["penfold020pv1", "penfold020pv2"]), mbas: new Set(["penfold020"]), linesByMba: new Map() },
    )
    assert.notEqual(s.kind, "relabel")
  })
})
