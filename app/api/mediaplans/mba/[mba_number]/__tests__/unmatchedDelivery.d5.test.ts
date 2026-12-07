/**
 * D5: GET /api/mediaplans/mba/[mba]/unmatched-delivery is staff only (admin, never
 * a client), 404 when the unmapped_delivery switch is off, and returns only this
 * plan's rows. The real requireRole and rbac run; the session, the switch and the
 * warehouse read are mocked.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()
const ROLES = "https://assembledview.com/roles"

let sessionUser: Record<string, unknown> | null = null
let switchOn = true
const getUnmappedMock = mock.fn(async () => ({
  windowDays: 30,
  summary: [],
  rows: [
    { channel: "Social - Meta", platformEntityId: "1", name: "x-boss010sm1 - copy", campaignName: "", account: null,
      firstDate: "2026-01-01", lastDate: "2026-01-05", spend: 10, impressions: 1, currentLineItemId: "copy",
      suggestion: { kind: "relabel", mba: "boss010", lineItemId: "boss010sm1", action: "" } },
    { channel: "Social - Meta", platformEntityId: "2", name: "golf001sm1-v2", campaignName: "", account: null,
      firstDate: "2026-01-01", lastDate: "2026-01-05", spend: 99, impressions: 1, currentLineItemId: "v2",
      suggestion: { kind: "relabel", mba: "golf001", lineItemId: "golf001sm1", action: "" } },
  ],
}))

if (typeof mock.module === "function") {
  await mock.module("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => (sessionUser ? { user: sessionUser } : null) } },
  })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/snowflake/query", { namedExports: { querySnowflake: async () => [] } })
  await mock.module("@/lib/pacing/admin/unmappedDelivery", {
    namedExports: {
      getUnmappedDelivery: getUnmappedMock,
      daysUnmatched: () => 5,
    },
  })
}

const route = skip ? null : await import("../unmatched-delivery/route")

async function get(mba: string) {
  return route!.GET(new NextRequest(`http://localhost/api/mediaplans/mba/${mba}/unmatched-delivery`), {
    params: Promise.resolve({ mba_number: mba }),
  })
}

test("no session is 401, a client (even with admin) is 403, and nothing is read", { skip }, async () => {
  getUnmappedMock.mock.resetCalls()
  sessionUser = null
  assert.equal((await get("boss010")).status, 401)
  sessionUser = { email: "c@x.example", [ROLES]: ["client"] }
  assert.equal((await get("boss010")).status, 403)
  sessionUser = { email: "c@x.example", [ROLES]: ["admin", "client"] }
  assert.equal((await get("boss010")).status, 403)
  assert.equal(getUnmappedMock.mock.callCount(), 0)
})

test("switch off is 404", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  switchOn = false
  assert.equal((await get("boss010")).status, 404)
  switchOn = true
})

test("admin gets only this plan's rows", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  const res = await get("BOSS010")
  assert.equal(res.status, 200)
  const body = (await res.json()) as { rows: { platformEntityId: string }[] }
  assert.deepEqual(body.rows.map((r) => r.platformEntityId), ["1"])
})
