import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../../test/mockModuleHarness.js"
import type { MediaPlanMaster } from "../../../types/mediaPlanMaster.js"

const skip = mockModuleSkip()

const fetchLineItemsForVersionsByEndpoints = mock.fn(
  async (_versionIds: readonly number[], _endpoints: readonly string[]) =>
    new Map<string, Record<string, unknown>[]>()
)
const readPlanMasters = mock.fn(async () => [] as Record<string, unknown>[])
const readPlanVersionsForMbas = mock.fn(
  async (_mbaNumbers: readonly string[]) => [] as Record<string, unknown>[]
)
const readPacingMasters = mock.fn(async () => [] as Record<string, unknown>[])
const readPacingVersions = mock.fn(async () => [] as Record<string, unknown>[])

const LIVE_MASTER: MediaPlanMaster = {
  id: 12,
  mba_number: "BICAU002",
  mp_client_name: "Penfolds",
  mp_campaignname: "Channel Factory",
  version_number: 4,
  campaign_status: "booked",
  campaign_start_date: "2026-01-01",
  campaign_end_date: "2026-12-31",
  mp_campaignbudget: 1000,
}

const VERSION_ROW = { id: 88, version_number: 4, brand: "Penfolds" }

if (supportsMockModule()) {
  await mock.module!("@/lib/data/readMediaPlans", {
    namedExports: {
      fetchLineItemsForVersionsByEndpoints,
      readPlanMasters,
      readPlanVersionsForMbas,
    },
  })
  await mock.module!("@/lib/data/readPacing", {
    namedExports: { readPacingMasters, readPacingVersions },
  })
  await mock.module!("@/lib/xano/campaignKpi", {
    namedExports: { fetchCampaignKpisForMbas: async () => [] },
  })
  await mock.module!("@/lib/snowflake/search-campaigns-pacing", {
    namedExports: { getSearchCampaignsPacingData: async () => [] },
  })
}

function resetMocks() {
  fetchLineItemsForVersionsByEndpoints.mock.resetCalls()
  readPlanMasters.mock.resetCalls()
  readPlanVersionsForMbas.mock.resetCalls()
  readPacingMasters.mock.resetCalls()
  readPacingVersions.mock.resetCalls()
  fetchLineItemsForVersionsByEndpoints.mock.mockImplementation(async () => new Map())
  readPlanMasters.mock.mockImplementation(async () => [])
  readPlanVersionsForMbas.mock.mockImplementation(async () => [])
  readPacingMasters.mock.mockImplementation(async () => [])
  readPacingVersions.mock.mockImplementation(async () => [])
}

test(
  "search postgres backend reads media_plan_search at the published version",
  { skip },
  async () => {
    const { resolveLiveSearchLineItemInputs } = await import("../fetchSearchPacingCampaignRows.js")
    resetMocks()
    readPlanMasters.mock.mockImplementation(async () => [
      LIVE_MASTER as unknown as Record<string, unknown>,
    ])
    readPlanVersionsForMbas.mock.mockImplementation(async () => [
      { id: VERSION_ROW.id, mba_number: "BICAU002", version_number: 4, brand: "Penfolds" },
    ])
    fetchLineItemsForVersionsByEndpoints.mock.mockImplementation(
      async () => new Map([[`${VERSION_ROW.id}:media_plan_search`, [{ line_item_id: "bicau002se1", id: 9 }]]])
    )

    const rows = await resolveLiveSearchLineItemInputs({
      asOfDate: "2026-09-16",
      allowedClientSlugs: null,
    })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]!.searchRow.line_item_id, "bicau002se1")
    assert.deepEqual(readPlanVersionsForMbas.mock.calls[0]?.arguments[0], ["BICAU002"])
    const [versionIds, endpoints] = fetchLineItemsForVersionsByEndpoints.mock.calls[0]!
      .arguments as [number[], string[]]
    assert.deepEqual(endpoints, ["media_plan_search"])
    assert.deepEqual(versionIds, [VERSION_ROW.id])
  }
)

