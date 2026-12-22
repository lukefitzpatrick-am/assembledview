import assert from "node:assert/strict"
import test from "node:test"

import { resolveCampaignExpectedSpendToDate } from "@/lib/spend/resolveCampaignExpectedSpend"

// C-823: a campaign whose plan has media but nothing due yet at the as-of.
const SCHEDULE = [{ monthYear: "December 2026", mediaCosts: { socialMedia: "$5,000.00" }, mediaTotal: "$5,000.00" }]
const BILLING = [{ monthYear: "December 2026", mediaTotal: "$5,000.00", feeTotal: "$555.56", totalAmount: "$5,555.56" }]

test("C-823: a delivery schedule with media is the answer even when nothing is due yet", () => {
  const value = resolveCampaignExpectedSpendToDate({
    deliverySchedule: SCHEDULE,
    billingSchedule: BILLING,
    monthlySpend: [],
    campaignStartISO: "2026-12-03",
    campaignEndISO: "2026-12-31",
    monthlyOpts: { campaignStartISO: "2026-12-03", campaignEndISO: "2026-12-31", asOfISO: "2026-12-02" },
    metricsExpectedSpendToDate: 172.41,
    basis: "media",
  })
  assert.equal(value, 0)
})

test("C-823: the billing fallback on a media basis reads media, not media plus fees", () => {
  const value = resolveCampaignExpectedSpendToDate({
    deliverySchedule: [],
    billingSchedule: BILLING,
    monthlySpend: [],
    campaignStartISO: "2026-12-03",
    campaignEndISO: "2026-12-31",
    monthlyOpts: { campaignStartISO: "2026-12-03", campaignEndISO: "2026-12-31", asOfISO: "2026-12-31" },
    basis: "media",
  })
  assert.equal(Math.round(value * 100) / 100, 5000)
  const allIn = resolveCampaignExpectedSpendToDate({
    deliverySchedule: [],
    billingSchedule: BILLING,
    monthlySpend: [],
    campaignStartISO: "2026-12-03",
    campaignEndISO: "2026-12-31",
    monthlyOpts: { campaignStartISO: "2026-12-03", campaignEndISO: "2026-12-31", asOfISO: "2026-12-31" },
  })
  assert.equal(Math.round(allIn * 100) / 100, 5555.56)
})
