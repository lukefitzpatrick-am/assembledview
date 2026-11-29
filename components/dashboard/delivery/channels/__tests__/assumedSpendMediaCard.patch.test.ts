import assert from "node:assert/strict"
import { it } from "node:test"

import { buildAssumedSpendSection } from "../assumedSpendAdapter"

// golf025 print (Patch Adams, 6 Nov): two of four insertions run, the Delivery
// media bar read full. It fills to assumed-to-date ÷ delivery media.
it("Delivery media fills to assumed ÷ media, not to the assumed card's own pace", () => {
  const section = buildAssumedSpendSection({
    key: "assumed-spend",
    lineItems: [
      {
        line_item_id: "golf025NP1",
        sourceTable: "media_plan_newspaper",
        mediaTypeLabel: "Newspaper",
        buy_type: "insertions",
        platform: "Herald Sun",
        bursts: [
          { budget: 1000, startDate: "2026-10-01", endDate: "2026-10-01" },
          { budget: 3000, startDate: "2026-11-20", endDate: "2026-11-20" },
        ],
      },
    ],
    campaignStart: "2026-10-01",
    campaignEnd: "2026-11-30",
    lastSyncedAt: null,
    asOfDate: "2026-10-12",
  })
  assert.ok(section)
  const [spend, media] = section.aggregate.progressCards
  assert.equal(spend?.progress, 1)
  assert.equal(media?.title, "Delivery media")
  assert.equal(media?.progress, 0.25)
  assert.equal(section.lineItems[0]?.block.progressCards[1]?.progress, 0.25)
})
