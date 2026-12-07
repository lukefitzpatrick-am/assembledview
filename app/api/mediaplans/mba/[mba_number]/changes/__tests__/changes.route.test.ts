/**
 * GET /api/mediaplans/mba/[mba_number]/changes is staff only (every saved
 * version, published or not) and reads only. Needs --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../../../../../../lib/test/mockModuleHarness.js"

const skip = mockModuleSkip()

let allowed = true
const requireRoleMock = mock.fn(async () =>
  allowed
    ? { session: { user: { email: "staff@example.com" } }, roles: ["admin"] as const, clientSlug: null, grantedByAllowlist: false }
    : { response: NextResponse.json({ error: "forbidden" }, { status: 403 }) },
)
const readMock = mock.fn(async (_mba: string, version: number | null) => ({
  ok: true as const,
  version: { versionNumber: version ?? 3, createdAt: "2026-12-01T00:00:00Z", publishedAt: null, publishedBy: null },
  previous: null,
  versionNumbers: [1, 2, 3],
  changes: null,
}))

if (supportsMockModule()) {
  await mock.module!("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module!("@/lib/data/readPlanVersionChanges", { namedExports: { readPlanVersionChanges: readMock } })
}

async function get(query: string) {
  const { GET } = await import("../route.js")
  return GET(new NextRequest(`http://localhost/api/mediaplans/mba/krusty002/changes${query}`), {
    params: Promise.resolve({ mba_number: "krusty002" }),
  })
}

test("a client (not staff) is refused and nothing is read", { skip }, async () => {
  allowed = false
  readMock.mock.resetCalls()
  const res = await get("?version=2")
  assert.equal(res.status, 403)
  assert.equal(readMock.mock.calls.length, 0)
})

test("staff get the version asked for; no version means the newest", { skip }, async () => {
  allowed = true
  readMock.mock.resetCalls()
  const res = await get("?version=2")
  assert.equal(res.status, 200)
  assert.equal(((await res.json()) as { version: { versionNumber: number } }).version.versionNumber, 2)
  assert.deepEqual(readMock.mock.calls[0]!.arguments, ["krusty002", 2])
  await get("")
  assert.deepEqual(readMock.mock.calls[1]!.arguments, ["krusty002", null])
})

test("a version that is not a positive whole number is 400", { skip }, async () => {
  allowed = true
  readMock.mock.resetCalls()
  for (const q of ["?version=0", "?version=abc", "?version=1.5"]) {
    assert.equal((await get(q)).status, 400, q)
  }
  assert.equal(readMock.mock.calls.length, 0)
})
