/**
 * B23fix (B23 review finding 4, Luke 3 Nov 2026): the hub Delivered double
 * count fix. The Direct leg leaves out social and search lines the snapshot
 * already counts. Its switch, `hub_delivered_dedupe`, is retired (always on).
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

// BICAU001SM1 shape: $100 platform spend in the snapshot, $80 reported on the Direct leg.
const snapshot = {
  asOf: "2026-11-02",
  planTotals: { spendToDate: 100, impressions: 1000, clicks: 10, results: 0, video3sViews: 0 },
  channels: [{ group: "social_meta", lines: [{ lineItemId: "bicau001sm1", spendToDate: 100, impressions: 1000, clicks: 10 }] }],
}
const directGroups = [
  {
    mbaNumber: "BICAU001",
    totalReported: 80,
    lineItems: [{ lineItemId: "bicau001sm1", totalReported: 80, totalActual: 100, daily: [] }],
  },
]

if (supportsMockModule()) {
  await mock.module!("@/lib/delivery/loadDeliverySnapshot", {
    namedExports: { loadDeliverySnapshot: async () => snapshot },
  })
  await mock.module!("@/lib/pacing/direct/fetchDirectPacingRows", {
    namedExports: { fetchDirectPacingRows: async () => directGroups },
  })
  const dates = await import("../../dates/melbourne.js")
  await mock.module!("@/lib/dates/melbourne", {
    namedExports: { ...dates, getMelbourneTodayISO: () => "2026-11-02" },
  })
}

test("campaign strip Delivered: counted once", { skip }, async () => {
  const { getDeliveredTotalsForCampaign } = await import("../getDeliveredTotalsForCampaign.js")
  const totals = await getDeliveredTotalsForCampaign({
    mbaNumber: "BICAU001",
    lineItemsMap: { television: [{ line_item_id: "bicau001tv1" }], socialMedia: [{ line_item_id: "bicau001sm1" }] },
  })
  assert.equal(totals.spendToDate, 100)
})

test("campaign and client totals both leave out platform social and search (text check)", async () => {
  const { readFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  for (const f of ["getDeliveredTotalsForClient.ts", "getDeliveredTotalsForCampaign.ts"]) {
    const src = readFileSync(join(process.cwd(), "lib/delivery", f), "utf8")
    assert.match(src, /excludePlatformSocialAndSearch: true,/, f)
    assert.doesNotMatch(src, /excludePlatformSocialAndSearch: deliveryFlags\.fixedCostFromDate/, f)
  }
})
