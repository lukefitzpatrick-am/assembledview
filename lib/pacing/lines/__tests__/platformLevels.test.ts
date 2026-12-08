import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { programmaticFixture, searchFixture, socialFixture } from "@/lib/pacing/channel/__tests__/fixtures"

import { platformLevelsByLine } from "../platformLevels.js"

const m = { impressions: 1000, clicks: 10, results: 1, videoViews: 0, ctr: 0.01, conversionRate: 0.1, cpm: 5, cpv: null, vtr: null }

describe("platformLevelsByLine", () => {
  it("keys each line's platform campaigns and ad sets by lower-case id", () => {
    const social = socialFixture({
      lineItemId: "KRUSTY003SM1",
      platformCampaigns: [
        { ...m, spend: 300, campaignId: "c1", campaignName: "Summer", adSets: [{ ...m, spend: 300, entityId: "a1", entityName: "" }] },
      ],
    })
    const out = platformLevelsByLine({ search: [], social: [social], programmatic: [] })
    const levels = out.get("krusty003sm1")!
    assert.equal(levels[0]!.name, "Summer")
    assert.equal(levels[0]!.spend, 300)
    // A blank platform name falls back to the id.
    assert.equal(levels[0]!.children![0]!.name, "a1")
  })

  it("reads search spend from the line total and skips lines with no breakdown", () => {
    const k = { spendToDateLineTotal: 120, spendToDateCurrentBurst: 0, spendYesterday: 0, impressions: 50, clicks: 5, conversions: 2, revenue: 0, cpc: null, ctr: null, cpm: null }
    const search = searchFixture({
      lineItemId: "krusty003se1",
      platformCampaigns: [{ ...k, campaignId: "g1", campaignName: "Brand", adGroups: [{ ...k, platformLineItemId: "ag1", lineItemName: "Menu" }] }],
    })
    const out = platformLevelsByLine({ search: [search], social: [], programmatic: [programmaticFixture()] })
    assert.equal(out.get("krusty003se1")![0]!.children![0]!.spend, 120)
    assert.equal(out.get("krusty003se1")![0]!.results, 2)
    assert.equal(out.size, 1)
  })
})
