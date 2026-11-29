/**
 * GET /api/mi/exports/download: every session goes through checkClientMbaAccess
 * (C-413). A roleless session used to skip it. Requires Node 22+ module mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../../../../../lib/test/mockModuleHarness.js"

const skip = mockModuleSkip()

const checkClientMbaAccessMock = mock.fn(
  async (_req: unknown, _mba: string) =>
    ({ ok: false, response: NextResponse.json({ error: "forbidden" }, { status: 403 }) }) as
      | { ok: true; isClient: boolean }
      | { ok: false; response: NextResponse },
)
const getPrivateBlobMock = mock.fn(async (_pathname: string) => null)

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => ({ user: { email: "nobody@example.com" } }) } },
  })
  await mock.module!("@/lib/auth/checkClientMbaAccess", {
    namedExports: { checkClientMbaAccess: checkClientMbaAccessMock },
  })
  await mock.module!("@/lib/creative/getPrivateBlob", {
    namedExports: { getPrivateBlob: getPrivateBlobMock },
  })
}

test("roleless session is tenant-checked and denied before the blob read", { skip }, async () => {
  const { GET } = await import("../route.js")
  const path = encodeURIComponent("exports/mi/krusty001/mi-abc.xlsx")
  const res = await GET(new NextRequest(`http://localhost/api/mi/exports/download?path=${path}`))
  assert.equal(res.status, 403)
  assert.equal(checkClientMbaAccessMock.mock.callCount(), 1)
  assert.equal(checkClientMbaAccessMock.mock.calls[0].arguments[1], "krusty001")
  assert.equal(getPrivateBlobMock.mock.callCount(), 0)
})
