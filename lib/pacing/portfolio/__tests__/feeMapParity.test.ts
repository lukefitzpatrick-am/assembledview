/**
 * Fee-map parity: the book build reads fee snapshots for every version a
 * channel row names, as the campaign detail does. A composer row cached
 * before a newer publish (version 77 here, absent from the live versions
 * read) must still get its own fee snapshot, or its estimate stays gross.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../../test/mockModuleHarness.js"
import { sourceVersionIds } from "../sourceVersionIds.js"
import { p6AssembleInput } from "./p6Fixture.js"

const skip = mockModuleSkip()

const input = p6AssembleInput()
const STALE_VERSION = 77
const sources = {
  ...input,
  social: input.social.map((row) => ({ ...row, mediaPlanVersionId: STALE_VERSION })),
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
  await mock.module!("@/lib/pacing/campaigns/fetchSearchPacingCampaignRows", {
    namedExports: { fetchSearchPacingCampaignRows: async () => sources.search },
  })
  await mock.module!("@/lib/pacing/social/fetchSocialPacingCampaignRows", {
    namedExports: { fetchSocialPacingCampaignRows: async () => sources.social },
  })
  await mock.module!("@/lib/pacing/programmatic/fetchProgrammaticPacingCampaignRows", {
    namedExports: { fetchProgrammaticPacingCampaignRows: async () => sources.programmatic },
  })
  await mock.module!("@/lib/pacing/ad-serving/fetchAdServingPacingCampaignRows", {
    namedExports: { fetchAdServingPacingCampaignRows: async () => sources.adServing },
  })
  await mock.module!("@/lib/pacing/direct/fetchDirectPacingRows", {
    namedExports: { fetchDirectPacingRows: async () => sources.direct },
  })
}

test("sourceVersionIds lists each positive channel version once, direct excluded", () => {
  const ids = sourceVersionIds({
    search: [{ mediaPlanVersionId: 3 }, { mediaPlanVersionId: 3 }],
    social: [{ mediaPlanVersionId: 0 }],
    programmatic: [{ mediaPlanVersionId: Number.NaN }],
    adServing: [{ mediaPlanVersionId: 9 }],
  } as never)
  assert.deepEqual(ids.sort(), [3, 9])
})

test("the book reads fee snapshots for every source version (parity with campaign detail)", { skip }, async () => {
  const { buildCampaignPacingRows } = await import("../buildCampaignPacingRows.js")
  let asked: number[] = []
  await buildCampaignPacingRows({
    asOfDate: input.asOfDate,
    allowedClientSlugs: null,
    loadFeePcts: async ({ versionIds }: { versionIds: readonly number[] }) => {
      asked = [...versionIds]
      return {}
    },
  })
  assert.ok(asked.includes(STALE_VERSION), `fee read missed version ${STALE_VERSION}: ${asked}`)
  for (const id of sourceVersionIds(sources)) assert.ok(asked.includes(id))
  assert.equal(new Set(asked).size, asked.length)
})
