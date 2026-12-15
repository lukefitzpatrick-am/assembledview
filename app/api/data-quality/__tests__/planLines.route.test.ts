/** Sources link pickers' plan lines route: admin only, switch off 404, channel required, read by channel. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: { email?: string } }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: { email: "a@am.test" } }, roles: ["admin"] }))
let switchOn = true
const readMock = mock.fn(async (_channel: string) => [{ client: "The Y", mba: "they001", lineItemId: "they001sm1" }])

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/dataQuality/planLines.server", { namedExports: { readPlanLines: readMock } })
}

const { GET } = await import("../plan-lines/route")
const get = (qs: string) => new NextRequest(`http://localhost/api/data-quality/plan-lines?${qs}`)

test("a client gets 403; switch off 404; no channel 400; nothing is read", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await GET(get("channel=Social%20-%20Meta"))).status, 403)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
  switchOn = false
  try {
    assert.equal((await GET(get("channel=Social%20-%20Meta"))).status, 404)
  } finally {
    switchOn = true
  }
  assert.equal((await GET(get(""))).status, 400)
  assert.equal(readMock.mock.callCount(), 0)
})

test("returns the published lines for the name's channel", { skip }, async () => {
  const res = await GET(get("channel=Social%20-%20Meta"))
  assert.equal(res.status, 200)
  assert.deepEqual(readMock.mock.calls[0]!.arguments[0], "Social - Meta")
  assert.equal(((await res.json()) as { lines: unknown[] }).lines.length, 1)
})
