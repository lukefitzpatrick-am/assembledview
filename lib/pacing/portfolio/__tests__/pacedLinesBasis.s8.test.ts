/**
 * S8 (Luke: paced lines only) on the portfolio row. Television has no
 * reader, so with the paced basis its plan leaves the campaign expected and budget.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { directGroupFixture, directLineFixture, socialFixture } from "@/lib/pacing/channel/__tests__/fixtures"
import { assembleCampaignPacingRows } from "@/lib/pacing/portfolio/assembleCampaignPacingRows"
import { toCents } from "@/lib/money/cents"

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

function row(args: { pacedLinesBasis?: boolean; direct?: ReturnType<typeof directGroupFixture>[] }) {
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
        },
      ],
    ]),
    pacedLinesBasis: args.pacedLinesBasis,
  })
  assert.ok(out)
  return out
}

describe("S8 paced lines basis", () => {
  it("off: whole-campaign expected and the plan budget, as before", () => {
    const off = row({})
    const social = off.channels.find((ch) => ch.channelKey.startsWith("social-"))
    assert.ok(social)
    assert.equal(off.budget, 6_200)
    assert.equal(off.planBudget, undefined)
    // Television's half of the schedule is in expected with no spend against it.
    assert.ok(toCents(off.expectedToDate) > toCents(social.expectedToDate) * 1.9)
  })

  it("on: expected and budget cover only the channels that report spend", () => {
    const on = row({ pacedLinesBasis: true })
    const social = on.channels.find((ch) => ch.channelKey.startsWith("social-"))
    assert.ok(social)
    assert.equal(toCents(on.expectedToDate), toCents(social.expectedToDate))
    assert.equal(on.budget, 3_100)
    assert.equal(on.planBudget, 6_200)
    assert.equal(on.spendToDate, 1_000)
    const off = row({})
    assert.ok(on.spendPct > off.spendPct * 1.9)
  })
  it("on: a channel that reports spend with no schedule slice keeps a budget share of expected", () => {
    const direct = directGroupFixture({
      mbaNumber: "golf025",
      clientName: "Golf",
      campaignName: "Australian Open",
      campaignStartDate: "2026-10-01",
      campaignEndDate: "2026-10-31",
      lineItems: [directLineFixture({ lineItemId: "golf025zz1", mbaNumber: "golf025", totalReported: 500, totalBudget: 3_100 })],
    })
    const on = row({ pacedLinesBasis: true, direct: [direct] })
    const orphan = on.channels.find((ch) => ch.lineItemIds.includes("golf025zz1"))
    assert.ok(orphan)
    assert.ok(orphan.expectedToDate > 0)
    const off = row({ direct: [direct] })
    const offOrphan = off.channels.find((ch) => ch.lineItemIds.includes("golf025zz1"))
    assert.equal(offOrphan?.expectedToDate, 0)
  })
})
