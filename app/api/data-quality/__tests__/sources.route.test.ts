/** Data quality > Sources route: admin only, a failed unmatched read still returns the grid. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: { email?: string } }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: {} }, roles: ["admin"] }))
const arrivalMock = mock.fn(async () => [{ key: "reddit", days: [], syncedAt: null, liveLines: 0, lastFile: null }])
const startedMock = mock.fn(async (): Promise<unknown[]> => [{ mbaNumber: "jayco023", clientName: "Jayco", campaignName: "Tent", startDate: "2026-11-30" }])
const unmatchedMock = mock.fn(async (): Promise<{ rows: unknown[] }> => ({ rows: [{ channel: "Social - Meta", suggestion: { mba: null } }] }))

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/dataQuality/sourceArrival.server", { namedExports: { readSourceArrival: arrivalMock } })
  await mock.module("@/lib/pacing/admin/unmappedDelivery", { namedExports: { getUnmappedDelivery: unmatchedMock } })
  await mock.module("@/lib/dataQuality/arrivalRecord.server", { namedExports: { readFirstSyncs: async () => new Map([["reddit", "2026-12-15 04:00"]]) } })
  await mock.module("@/lib/dataQuality/ignoredNames.server", { namedExports: { listIgnoredNames: async () => [], ignoredKey: (c: string, e: string) => `${c}|${e}` } })
  await mock.module("@/lib/dataQuality/clientNames.server", { namedExports: { clientNamesFor: async () => ({}) } })
  await mock.module("@/lib/dataQuality/sources.server", { namedExports: { readStartedStillPlanned: startedMock } })
  await mock.module("@/lib/dataQuality/accountNames.server", {
    namedExports: {
      readAccountNames: async () => ({
        google_ads: { "2503623959": "Boss Engineering AU", "7": "Google wins" },
        microsoft_ads: { "180001": "Boss Bing", "7": "Bing" },
        meta: { "555": "The Y AU" },
        tiktok: {},
        pinterest: {},
        reddit: {},
      }),
    },
  })
  await mock.module("@/lib/snowflake/query", { namedExports: { querySnowflake: async () => [] } })
}

const { GET } = await import("../sources/route")
const get = () => new NextRequest("http://localhost/api/data-quality/sources")

test("a client gets 403 and nothing is read", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await GET(get())).status, 403)
  assert.equal(arrivalMock.mock.callCount(), 0)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
})

test("a failed unmatched read still returns the grid", { skip }, async () => {
  unmatchedMock.mock.mockImplementationOnce(async () => {
    throw new Error("timeout")
  })
  const res = await GET(get())
  assert.equal(res.status, 200)
  const body = (await res.json()) as { sources: unknown[]; unmatched: unknown[]; unmatchedError: boolean; now: { ymd: string } }
  assert.equal(body.sources.length, 1)
  assert.equal((body.sources[0] as { firstSyncedAt: string }).firstSyncedAt, "2026-12-15 04:00")
  assert.deepEqual(body.unmatched, [])
  assert.equal(body.unmatchedError, true)
  assert.match(body.now.ymd, /^\d{4}-\d{2}-\d{2}$/)
})

test("Q563: started but still Planned plans come back; a failed read lists none", { skip }, async () => {
  const ok = (await (await GET(get())).json()) as { startedPlanned: { mbaNumber: string }[] }
  assert.deepEqual(ok.startedPlanned.map((p) => p.mbaNumber), ["jayco023"])
  startedMock.mock.mockImplementationOnce(async () => {
    throw new Error("db down")
  })
  const res = await GET(get())
  assert.equal(res.status, 200)
  assert.deepEqual(((await res.json()) as { startedPlanned: unknown[] }).startedPlanned, [])
})

test("group labels get Google Ads and Microsoft Ads account names in one map (Luke 16 Dec)", { skip }, async () => {
  const body = (await (await GET(get())).json()) as { accountNames: Record<string, string> }
  assert.deepEqual(body.accountNames, { "2503623959": "Boss Engineering AU", "180001": "Boss Bing", "7": "Google wins" })
})
