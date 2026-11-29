/**
 * S7 part 2 (C-390): a Not tracked line's plan leaves its channel's expected
 * slice on the portfolio row.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { directGroupFixture, directLineFixture, socialFixture } from "@/lib/pacing/channel/__tests__/fixtures"
import { assembleCampaignPacingRows } from "@/lib/pacing/portfolio/assembleCampaignPacingRows"
import { toCents } from "@/lib/money/cents"
import { assumedLineToDateCents, type AssumedExpectedLine } from "@/lib/spend/assumedSpend"

const AS_OF = "2026-10-16"

const deliverySchedule = [
  {
    month: "October 2026",
    mediaCosts: { socialMedia: "$3,100.00", television: "$3,100.00" },
    mediaTotal: "$6,200.00",
    feeTotal: "$0.00",
    totalAmount: "$6,200.00",
  },
]

const notTrackedSocial: AssumedExpectedLine = {
  id: "golf025sm2",
  scheduleKey: "social",
  plannedMedia: 1_550,
  buyType: "cpm",
  bursts: [
    {
      rawBudget: 1_550,
      budgetIncludesFees: false,
      clientPaysForMedia: false,
      feePct: 0,
      buyType: "cpm",
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    },
  ],
}

function row(args: { notTrackedLines?: AssumedExpectedLine[]; direct?: ReturnType<typeof directGroupFixture>[] }) {
  const [out] = assembleCampaignPacingRows({
    asOfDate: AS_OF,
    allowedClientSlugs: null,
    liveOnly: true,
    search: [],
    social: [
      socialFixture({
        mbaNumber: "golf025",
        clientName: "Golf",
        campaignName: "Australian Open",
        campaignStartDate: "2026-10-01",
        campaignEndDate: "2026-10-31",
        lineItemId: "golf025SM1",
        spendToDateLineTotal: 1_000,
        totalLineItemBudget: 3_100,
        impressions: 10_000,
      }),
    ],
    programmatic: [],
    adServing: [],
    direct: args.direct ?? [],
    schedulesByMba: new Map([
      [
        "golf025",
        {
          deliverySchedule,
          campaignBudget: 6_200,
          ...(args.notTrackedLines ? { notTrackedLines: args.notTrackedLines } : {}),
        },
      ],
    ]),
  })
  assert.ok(out)
  return out
}

describe("S7 part 2 Not tracked line", () => {
  it("leaves its channel's expected slice", () => {
    const base = row({})
    const cut = row({ notTrackedLines: [notTrackedSocial] })
    const before = base.channels.find((ch) => ch.channelKey.startsWith("social-"))
    const after = cut.channels.find((ch) => ch.channelKey.startsWith("social-"))
    assert.ok(before && after)
    const lineCents = assumedLineToDateCents(notTrackedSocial, AS_OF)
    assert.ok(lineCents > 0)
    assert.equal(toCents(after.expectedToDate), toCents(before.expectedToDate) - lineCents)
  })
  it("drops its reported spend from the Direct composer", () => {
    const direct = directGroupFixture({
      mbaNumber: "golf025",
      clientName: "Golf",
      campaignName: "Australian Open",
      campaignStartDate: "2026-10-01",
      campaignEndDate: "2026-10-31",
      lineItems: [directLineFixture({ lineItemId: "golf025sm2", mbaNumber: "golf025", totalReported: 700 })],
    })
    const kept = row({ direct: [direct] })
    const cut = row({ direct: [direct], notTrackedLines: [notTrackedSocial] })
    assert.equal(kept.spendToDate, 1_700)
    assert.equal(cut.spendToDate, 1_000)
    assert.equal(cut.channels.some((ch) => ch.lineItemIds.some((id) => id.toLowerCase() === "golf025sm2")), false)
  })
})
