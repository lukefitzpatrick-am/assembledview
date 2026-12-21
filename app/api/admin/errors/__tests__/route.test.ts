/**
 * /api/admin/errors (Q864): admins only; `ready: false` before SQL 0189;
 * the day span is clamped to 1 to 30.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: { email: string } }; roles: string[] } | { response: NextResponse }
const admin: Gate = { session: { user: { email: "admin@example.com" } }, roles: ["admin"] }
const requireAdminMock = mock.fn(async (): Promise<Gate> => admin)
const listMock = mock.fn(async (_days: number): Promise<unknown[] | null> => [])

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireAdmin: requireAdminMock } })
  await mock.module("@/lib/errors/errorEvents.server", { namedExports: { listErrorEvents: listMock } })
}

const { GET } = await import("../route")
const get = (q = "") => GET(new NextRequest(`http://localhost/api/admin/errors${q}`))

test("a non-admin is refused before any read", { skip }, async () => {
  const before = listMock.mock.callCount()
  requireAdminMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({ error: "forbidden" }, { status: 403 }) }))
  assert.equal((await get()).status, 403)
  assert.equal(listMock.mock.callCount(), before)
})

test("before SQL 0189 the list says it isn't ready", { skip }, async () => {
  listMock.mock.mockImplementationOnce(async () => null)
  assert.deepEqual(await (await get()).json(), { ready: false, days: 7, events: [] })
})

test("the day span is clamped", { skip }, async () => {
  await get("?days=400")
  assert.equal(listMock.mock.calls.at(-1)?.arguments[0], 30)
  await get("?days=0")
  assert.equal(listMock.mock.calls.at(-1)?.arguments[0], 1)
  await get("?days=abc")
  assert.equal(listMock.mock.calls.at(-1)?.arguments[0], 7)
})
