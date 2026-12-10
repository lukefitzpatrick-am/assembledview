/**
 * All live lines sparkline: a line carries its composer row's `recentDaily`
 * only where the daily platform rows add up to the card
 * (`lineDailyMatchesCard`), so fixed cost, estimated and direct lines get none.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../../test/mockModuleHarness.js"
import { p6AssembleInput } from "../../portfolio/__tests__/p6Fixture.js"
import { lineDailyMatchesCard } from "../lineDeepDive.js"

const skip = mockModuleSkip()

const input = p6AssembleInput()
const DAYS = Array.from({ length: 14 }, (_, i) => i + 1)
const withDays = <T,>(rows: T[]) => rows.map((row) => ({ ...row, recentDaily: DAYS }))
const sources = {
  ...input,
  search: withDays(input.search),
  social: withDays(input.social),
  programmatic: withDays(input.programmatic),
  adServing: withDays(input.adServing),
}

if (supportsMockModule()) {
  await mock.module!("@/lib/delivery/deliveryFlags.server", {
    namedExports: {
      readDeliveryFlags: async () => ({
        packageNoUnitTarget: true,
        fixedCostReportNet: true,
        fixedCostFromDate: false,
        oneNetMedia: true,
      }),
    },
  })
  await mock.module!("@/lib/pacing/campaigns/pacingRowsCache", {
    namedExports: {
      pacingScopeKey: () => "all",
      getCachedSearchPacingRows: async () => sources.search,
      getCachedSocialPacingRows: async () => sources.social,
      getCachedProgrammaticPacingRows: async () => sources.programmatic,
      getCachedAdServingPacingRows: async () => sources.adServing,
      getCachedDirectPacingRows: async () => sources.direct,
    },
  })
  await mock.module!("@/lib/data/readMediaPlans", {
    namedExports: { readPublishedOrLivePlanVersions: async () => [], readPlanVersionSchedulesByIds: async () => [] },
  })
  await mock.module!("@/lib/delivery/readMbaFeeSnapshots", {
    namedExports: { loadDirectDigitalFeePctsOrGross: async () => ({}) },
  })
}

test("a line gets the sparkline only where its daily rows match the card", { skip }, async () => {
  const { buildPacingLines } = await import("../buildPacingLines.js")
  const lines = await buildPacingLines({
    asOfDate: input.asOfDate,
    countToDate: input.asOfDate,
    allowedClientSlugs: null,
  })
  assert.ok(lines.length > 0)
  for (const line of lines) {
    assert.equal(Boolean(line.recentDaily), lineDailyMatchesCard(line), line.lineItemId)
  }
  assert.ok(lines.some((line) => line.recentDaily), "at least one line has a sparkline")
  assert.ok(lines.some((line) => !line.recentDaily), "at least one line has none")
})
