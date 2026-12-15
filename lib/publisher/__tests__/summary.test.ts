import assert from "node:assert/strict"
import test from "node:test"

import { summarisePublisherCampaigns } from "@/lib/publisher/summary"
import type { PublisherCampaignRow } from "@/lib/types/publisher"

const row = (over: Partial<PublisherCampaignRow>): PublisherCampaignRow => ({
  mbaNumber: "kk014",
  clientName: "Krusty Krab",
  campaignName: "Krabby Patty Summer",
  startDate: "2026-11-01",
  endDate: "2027-01-31",
  publisherSpendFy: 1000,
  mediaTypes: [],
  fixedCostMedia: "No",
  targetingDetails: "",
  ...over,
})

test("counts booked money, distinct clients, live campaigns and the next start", () => {
  const s = summarisePublisherCampaigns(
    [
      row({}),
      row({ mbaNumber: "kk016", campaignName: "Kelp Shake Trial", startDate: "2027-01-06", endDate: "2027-03-02", publisherSpendFy: 500 }),
      row({ mbaNumber: "bbb2", clientName: "bikini bottom bank ", campaignName: "Savings", startDate: "2026-12-20", endDate: "2027-02-01", publisherSpendFy: 250.5 }),
      row({ mbaNumber: "bbb1", clientName: "Bikini Bottom Bank", startDate: "2026-07-01", endDate: "2026-08-31", publisherSpendFy: 100 }),
    ],
    "2026-12-15",
  )
  assert.equal(s.bookedFy, 1850.5)
  assert.equal(s.clients, 2)
  assert.equal(s.live, 1)
  assert.deepEqual(s.next, { startDate: "2026-12-20", campaignName: "Savings", clientName: "bikini bottom bank " })
})

test("a campaign that starts or ends today is live; nothing ahead gives no next start", () => {
  const s = summarisePublisherCampaigns([row({ startDate: "2026-12-15", endDate: "2026-12-15" })], "2026-12-15")
  assert.equal(s.live, 1)
  assert.equal(s.next, null)
})
