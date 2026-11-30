/**
 * C-456: GET /api/mediaplans/mba/[mba_number] gives a client only a published
 * version, never a draft, whatever `?version=` asks for. Admin reads any version.
 * The real checkClientMbaAccess and rbac run; the session and reader are mocked.
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../../../../../lib/test/mockModuleHarness"
import { publishedOnlyVersionTarget } from "../../../../../../lib/data/readMbaPlanDetail"

const skip = mockModuleSkip()
const MBA = "test001"
const ROLES = "https://assembledview.com/roles"
const STAFF = { email: "planner@assembledmedia.com.au", [ROLES]: ["admin"] }
const CLIENT = { email: "client@acme.example", [ROLES]: ["client"], app_metadata: { mba_numbers: [MBA] } }

let sessionUser: Record<string, unknown> | null = null
const readMock = mock.fn(async (_q: Record<string, unknown>) => ({ ok: true as const, data: {} }))

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => (sessionUser ? { user: sessionUser } : null) } },
  })
  const real = await import("../../../../../../lib/data/readMbaPlanDetail")
  await mock.module!("@/lib/data/readMbaPlanDetail", {
    namedExports: { ...real, readMbaPlanDetailFromPostgres: readMock },
  })
}

test("published-only target: the published version, or an earlier published one, never a draft", () => {
  const versions = [
    { version_number: 1, published_at: "2026-10-01" },
    { version_number: 2, published_at: null },
    { version_number: 3, published_at: "2026-11-01" },
    { version_number: 4, published_at: null },
  ]
  assert.equal(publishedOnlyVersionTarget(null, 3, versions), 3)
  assert.equal(publishedOnlyVersionTarget(3, 3, versions), 3)
  assert.equal(publishedOnlyVersionTarget(1, 3, versions), 1)
  assert.equal(publishedOnlyVersionTarget(2, 3, versions), null)
  assert.equal(publishedOnlyVersionTarget(4, 3, versions), null)
  assert.equal(publishedOnlyVersionTarget(null, 0, versions), null)
})

test("the route asks for published-only reads for a client and not for admin", { skip }, async () => {
  const { GET } = await import("../route")
  const call = async (user: Record<string, unknown>) => {
    sessionUser = user
    readMock.mock.resetCalls()
    const res = await GET(new NextRequest(`http://localhost/api/mediaplans/mba/${MBA}?version=4`), {
      params: Promise.resolve({ mba_number: MBA }),
    })
    assert.equal(res.status, 200)
    return readMock.mock.calls[0]!.arguments[0]
  }
  assert.equal((await call(CLIENT)).publishedOnly, true)
  assert.equal((await call(STAFF)).publishedOnly, false)
})
