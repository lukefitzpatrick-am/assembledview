/** Home notice route (Q452): admin only; switch off gives an empty list without reading. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: object }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: {} }, roles: ["admin"] }))
let switchOn = true
const listMock = mock.fn(async () => [{ sourceKey: "meta", label: "Meta", syncedAt: null }])

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/dataQuality/arrivalRecord.server", { namedExports: { listMissingToday: listMock } })
}

const { GET } = await import("../missing/route")
const get = () => new NextRequest("http://localhost/api/data-quality/missing")

test("a client gets 403", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await GET(get())).status, 403)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
})

test("switch off: empty list, nothing read; on: today's missing sources", { skip }, async () => {
  switchOn = false
  assert.deepEqual(await (await GET(get())).json(), { missing: [] })
  assert.equal(listMock.mock.callCount(), 0)
  switchOn = true
  assert.deepEqual(await (await GET(get())).json(), { missing: [{ sourceKey: "meta", label: "Meta", syncedAt: null }] })
})
