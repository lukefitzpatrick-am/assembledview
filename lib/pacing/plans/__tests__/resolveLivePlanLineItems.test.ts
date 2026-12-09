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

const fetchAllMasters = mock.fn(async () => [] as MediaPlanMaster[])
const fetchCurrentVersionRowsForMasters = mock.fn(
  async (_masters: MediaPlanMaster[]) => new Map<string, { id: number; version_number: number; brand: string | null }>()
)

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
  await mock.module!("@/lib/pacing/campaigns/fetchSearchPacingCampaignRows", {
    namedExports: {
      fetchAllMasters,
      fetchCurrentVersionRowsForMasters,
    },
  })
}

function resetMocks() {
  fetchLineItemsForVersionsByEndpoints.mock.resetCalls()
  readPlanMasters.mock.resetCalls()
  readPlanVersionsForMbas.mock.resetCalls()
  fetchAllMasters.mock.resetCalls()
  fetchCurrentVersionRowsForMasters.mock.resetCalls()
  fetchLineItemsForVersionsByEndpoints.mock.mockImplementation(async () => new Map())
  readPlanMasters.mock.mockImplementation(async () => [])
  readPlanVersionsForMbas.mock.mockImplementation(async () => [])
  fetchAllMasters.mock.mockImplementation(async () => [])
  fetchCurrentVersionRowsForMasters.mock.mockImplementation(async () => new Map())
}

/** One call for every live version; each endpoint's lines keyed `${versionId}:${endpoint}`. */
function linesFrom(linesByEndpoint: Record<string, Record<string, unknown>[]>) {
  return async (versionIds: readonly number[], endpoints: readonly string[]) =>
    new Map(versionIds.flatMap((id) => endpoints.map((e) => [`${id}:${e}`, linesByEndpoint[e] ?? []] as const)))
}

async function withPostgresLines(
  linesByEndpoint: Record<string, Record<string, unknown>[]>
) {
  readPlanMasters.mock.mockImplementation(async () => [
    LIVE_MASTER as unknown as Record<string, unknown>,
  ])
  readPlanVersionsForMbas.mock.mockImplementation(async () => [
    { id: VERSION_ROW.id, mba_number: "BICAU002", version_number: 4, brand: "Penfolds" },
  ])
  fetchLineItemsForVersionsByEndpoints.mock.mockImplementation(linesFrom(linesByEndpoint))
}

test(
  "programmatic postgres backend reads each prog table at the published version",
  { skip },
  async () => {
    const { resolveLiveProgrammaticLineItemInputs } = await import(
      "../../programmatic/resolveLiveProgrammaticLineItems.js"
    )
    resetMocks()
    await withPostgresLines({
      media_plan_prog_video: [{ line_item_id: "bicau002pv1", id: 1 }],
    })

    const rows = await resolveLiveProgrammaticLineItemInputs({
      asOfDate: "2026-09-16",
      allowedClientSlugs: null,
    })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]!.progRow.line_item_id, "bicau002pv1")
    assert.equal(rows[0]!.channelFamily, "progVideo")
    assert.deepEqual(readPlanVersionsForMbas.mock.calls[0]?.arguments[0], ["BICAU002"])
    assert.equal(fetchLineItemsForVersionsByEndpoints.mock.calls.length, 1)
    const [versionIds, endpoints] = fetchLineItemsForVersionsByEndpoints.mock.calls[0]!
      .arguments as [number[], string[]]
    assert.deepEqual(versionIds, [VERSION_ROW.id])
    assert.ok(endpoints.includes("media_plan_prog_display"))
    assert.ok(endpoints.includes("media_plan_prog_video"))
    assert.ok(endpoints.includes("media_plan_prog_ooh"))
  }
)

test(
  "social postgres backend reads media_plan_social at the published version",
  { skip },
  async () => {
    const { resolveLiveSocialLineItemInputs } = await import(
      "../../social/resolveLiveSocialLineItems.js"
    )
    resetMocks()
    await withPostgresLines({
      media_plan_social: [{ line_item_id: "bicau002sm1", platform: "Meta", id: 2 }],
    })

    const rows = await resolveLiveSocialLineItemInputs({
      asOfDate: "2026-09-16",
      allowedClientSlugs: null,
    })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]!.socialRow.line_item_id, "bicau002sm1")
    assert.equal(fetchLineItemsForVersionsByEndpoints.mock.calls.length, 1)
    const [versionIds, endpoints] = fetchLineItemsForVersionsByEndpoints.mock.calls[0]!
      .arguments as [number[], string[]]
    assert.deepEqual(endpoints, ["media_plan_social"])
    assert.deepEqual(versionIds, [VERSION_ROW.id])
  }
)

test(
  "ad-serving postgres backend reads digital tables at the published version",
  { skip },
  async () => {
    const { resolveLiveAdServingLineItemInputs } = await import(
      "../../ad-serving/resolveLiveAdServingLineItems.js"
    )
    resetMocks()
    await withPostgresLines({
      media_plan_digi_display: [{ line_item_id: "bicau002dd1", id: 3 }],
    })

    const rows = await resolveLiveAdServingLineItemInputs({
      asOfDate: "2026-09-16",
      allowedClientSlugs: null,
    })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]!.digitalRow.line_item_id, "bicau002dd1")
    assert.equal(rows[0]!.channelFamily, "digitalDisplay")
    const [versionIds] = fetchLineItemsForVersionsByEndpoints.mock.calls[0]!.arguments as [number[], string[]]
    assert.deepEqual(versionIds, [VERSION_ROW.id])
  }
)

