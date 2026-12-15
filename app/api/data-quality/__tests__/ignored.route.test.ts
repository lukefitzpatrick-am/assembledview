/** Q464 "Not ours, ignore" route: admin only, switch off 404, a reason is needed, restore by id. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: { email?: string } }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: { email: "a@am.test" } }, roles: ["admin"] }))
let switchOn = true
const ignoreMock = mock.fn(async (_input: unknown, _by: string): Promise<unknown> => ({ id: 1 }))
const restoreMock = mock.fn(async (_id: number, _by: string) => true)

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/dataQuality/ignoredNames.server", { namedExports: { ignoreName: ignoreMock, restoreIgnoredName: restoreMock } })
  await mock.module("@/lib/audit/adminAudit", { namedExports: { withAdminAudit: <T>(h: T) => h } })
}

const { POST, DELETE } = await import("../ignored/route")
const post = (body: unknown) =>
  new NextRequest("http://localhost/api/data-quality/ignored", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })
const del = (id: string) => new NextRequest(`http://localhost/api/data-quality/ignored?id=${id}`, { method: "DELETE" })
const GOOD = { channel: "Social - Meta", platformEntityId: "123", name: "socia", reason: "Not our client" }

test("a client gets 403 and nothing is written", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await POST(post(GOOD))).status, 403)
  assert.equal(ignoreMock.mock.callCount(), 0)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
})

test("switch off: 404", { skip }, async () => {
  switchOn = false
  try {
    assert.equal((await POST(post(GOOD))).status, 404)
    assert.equal((await DELETE(del("1"))).status, 404)
  } finally {
    switchOn = true
  }
})

test("a blank reason is refused; a good one is saved under the admin's email", { skip }, async () => {
  assert.equal((await POST(post({ ...GOOD, reason: "   " }))).status, 400)
  assert.equal(ignoreMock.mock.callCount(), 0)
  const res = await POST(post(GOOD))
  assert.equal(res.status, 200)
  assert.deepEqual(ignoreMock.mock.calls[0]!.arguments, [GOOD, "a@am.test"])
  ignoreMock.mock.mockImplementationOnce(async () => "no table")
  assert.equal((await POST(post(GOOD))).status, 503)
})

test("restore: a bad id is 400, an id with no live ignore is 404", { skip }, async () => {
  assert.equal((await DELETE(del("x"))).status, 400)
  assert.equal((await DELETE(del("7"))).status, 200)
  assert.deepEqual(restoreMock.mock.calls[0]!.arguments, [7, "a@am.test"])
  restoreMock.mock.mockImplementationOnce(async () => false)
  assert.equal((await DELETE(del("7"))).status, 404)
})
