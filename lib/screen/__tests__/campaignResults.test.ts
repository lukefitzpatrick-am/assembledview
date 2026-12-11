import { describe, expect, it } from "vitest"

import { pickCampaignResultCandidates, toCampaignResult } from "@/lib/screen/campaignResults"
import { assertNoMoney } from "@/lib/screen/types"

const TODAY = "2026-12-11"

const campaign = (mbaNumber: string, over: Partial<{ startDate: string; endDate: string }> = {}) => ({
  mbaNumber,
  clientName: "Krusty Krab",
  campaignName: `Campaign ${mbaNumber}`,
  startDate: over.startDate ?? "2026-12-01",
  endDate: over.endDate ?? "2026-12-31",
  channels: ["search"],
})

const row = (mbaNumber: string, budget: number, over: Partial<{ pace: string; spendPct: number; ended: boolean }> = {}) => ({
  mbaNumber,
  budget,
  spendPct: over.spendPct ?? 98.6,
  timePct: 33.3,
  pace: (over.pace ?? "on_track") as "on_track",
  ended: over.ended,
})

describe("pickCampaignResultCandidates", () => {
  it("keeps live, reporting campaigns, biggest plan first, four at most", () => {
    const campaigns = ["a", "b", "c", "d", "e"].map((m) => campaign(m))
    const rows = [row("a", 10), row("b", 50), row("c", 30), row("d", 40), row("e", 20)]
    const picked = pickCampaignResultCandidates(campaigns, rows, TODAY)
    expect(picked.map((p) => p.campaign.mbaNumber)).toEqual(["b", "d", "c", "e"])
    expect(picked[0]).toMatchObject({ deliveredPct: 99, timePct: 33 })
  })

  it("leaves out campaigns not live, not reporting, ended, or not in the screen's list", () => {
    const campaigns = [campaign("upcoming", { startDate: "2026-12-20" }), campaign("quiet"), campaign("ended"), campaign("nan")]
    const rows = [
      row("upcoming", 90),
      row("quiet", 80, { pace: "no_delivery" }),
      row("ended", 70, { ended: true }),
      row("nan", 60, { spendPct: Number.NaN }),
      row("test-client", 100),
    ]
    expect(pickCampaignResultCandidates(campaigns, rows, TODAY)).toEqual([])
  })
})

describe("toCampaignResult", () => {
  it("returns counts and ratios only, with CTR as a fraction", () => {
    const [c] = pickCampaignResultCandidates([campaign("a")], [row("a", 10)], TODAY)
    const result = toCampaignResult(c!, { impressions: 200_000, clicks: 1_000, video3sViews: 0 })
    expect(result).toEqual({
      client: "Krusty Krab",
      campaign: "Campaign a",
      deliveredPct: 99,
      timePct: 33,
      impressions: 200_000,
      clicks: 1_000,
      ctr: 0.005,
      videoViews: 0,
    })
    expect(() => assertNoMoney({ campaignResults: { asOfDate: TODAY, items: [result] } })).not.toThrow()
  })

  it("has no CTR with no impressions", () => {
    const [c] = pickCampaignResultCandidates([campaign("a")], [row("a", 10)], TODAY)
    expect(toCampaignResult(c!, { impressions: 0, clicks: 0, video3sViews: 0 }).ctr).toBeNull()
  })
})
