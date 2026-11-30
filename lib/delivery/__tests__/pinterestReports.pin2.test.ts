import assert from "node:assert/strict"
import test from "node:test"

import { groupsFromDeliverySnapshot } from "@/lib/campaign-read/kpiRead"
import type { DeliveryChannelGroup } from "@/lib/ava/tools/summaries"
import { scheduleKeyForReportGroup } from "@/lib/spend/channelExpectedToDate"
import { SOCIAL_ADS_PLATFORMS, filterSocialAdsRows, socialPlatformOf } from "@/lib/webReport/socialAds"
import { lineHasDeliverySource } from "../deliveryState"

test("PIN2 step 3: social_pinterest is a connected social report group", () => {
  assert.equal(lineHasDeliverySource({ group: "social_pinterest" }), true)
  assert.equal(scheduleKeyForReportGroup("social_pinterest"), "social")
})

test("PIN2 step 3: Pinterest VTR is 3-second views over impressions in the KPI read", () => {
  const group = { group: "social_pinterest", lines: [], totals: {} } as unknown as DeliveryChannelGroup
  const [kpi] = groupsFromDeliverySnapshot([group])
  assert.equal(kpi.vtrThreeSecondViews, true)
  assert.equal(kpi.vtrTracked, true)
})

test("PIN2 step 3: the web report paid social filter knows Pinterest", () => {
  assert.ok((SOCIAL_ADS_PLATFORMS as readonly string[]).includes("pinterest"))
  assert.equal(socialPlatformOf("Social - Pinterest"), "pinterest")
  const totals = { impressions: 1, clicks: 0, spend: 1 }
  const rows = [
    { campaign: "SML001", channel: "Social - Pinterest", current: totals, previous: totals },
    { campaign: "SML001", channel: "Social - Meta", current: totals, previous: totals },
  ]
  assert.deepEqual(
    filterSocialAdsRows(rows, { platform: "pinterest" }).map((r) => r.channel),
    ["Social - Pinterest"],
  )
})
