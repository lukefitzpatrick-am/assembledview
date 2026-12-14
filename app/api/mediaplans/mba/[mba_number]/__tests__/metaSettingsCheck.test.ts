/**
 * Meta ad builder phase 0: GET /api/mediaplans/mba/[mba]/meta-settings-check is
 * staff only (admin, never a client), 404 while meta_settings_check is off, says
 * which secret is missing, and never reads Meta before those gates pass. The real
 * requireRole and rbac run; the session, the switch and the Meta read are mocked.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()
const ROLES = "https://assembledview.com/roles"

let sessionUser: Record<string, unknown> | null = null
let switchOn = true
let token: string | null = "tok"
const runMock = mock.fn(async (_token: string, mba: string) => ({ mbaNumber: mba, checkedAt: "", missing: null, accounts: [] }))

if (typeof mock.module === "function") {
  await mock.module("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => (sessionUser ? { user: sessionUser } : null) } },
  })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/meta/graph.server", { namedExports: { metaGraphToken: () => token } })
  await mock.module("@/lib/meta/settingsCheck.server", { namedExports: { runMetaSettingsCheck: runMock } })
}

const route = skip ? null : await import("../meta-settings-check/route")

async function get(mba: string) {
  return route!.GET(new NextRequest(`http://localhost/api/mediaplans/mba/${mba}/meta-settings-check`), {
    params: Promise.resolve({ mba_number: mba }),
  })
}

test("no session is 401, a client (even with admin) is 403, and Meta is not read", { skip }, async () => {
  runMock.mock.resetCalls()
  sessionUser = null
  assert.equal((await get("krusty012")).status, 401)
  sessionUser = { email: "c@x.example", [ROLES]: ["client"] }
  assert.equal((await get("krusty012")).status, 403)
  sessionUser = { email: "c@x.example", [ROLES]: ["admin", "client"] }
  assert.equal((await get("krusty012")).status, 403)
  assert.equal(runMock.mock.callCount(), 0)
})

test("switch off is 404; no token is 503 naming the secret", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  switchOn = false
  assert.equal((await get("krusty012")).status, 404)
  switchOn = true
  token = null
  const res = await get("krusty012")
  assert.equal(res.status, 503)
  assert.deepEqual(((await res.json()) as { missing: string[] }).missing, ["META_SYSTEM_USER_TOKEN"])
  assert.equal(runMock.mock.callCount(), 0)
  token = "tok"
})

test("the probe says whether the token is set and never reads Meta", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  runMock.mock.resetCalls()
  const probe = (mba: string) =>
    route!.GET(new NextRequest(`http://localhost/api/mediaplans/mba/${mba}/meta-settings-check?probe=1`), {
      params: Promise.resolve({ mba_number: mba }),
    })
  assert.deepEqual(await (await probe("krusty012")).json(), { configured: true })
  token = null
  assert.deepEqual(await (await probe("krusty012")).json(), { configured: false })
  token = "tok"
  sessionUser = { email: "c@x.example", [ROLES]: ["client"] }
  assert.equal((await probe("krusty012")).status, 403)
  assert.equal(runMock.mock.callCount(), 0)
})

test("admin runs the check for the normalised MBA", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  const res = await get("KRUSTY012")
  assert.equal(res.status, 200)
  assert.equal(runMock.mock.calls.at(-1)?.arguments[1], "krusty012")
})
