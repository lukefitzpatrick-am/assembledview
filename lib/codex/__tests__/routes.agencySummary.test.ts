/**
 * Q676: GET /api/codex/agency-summary. Session 401,
 * non-admin 403, no email 401; the viewer's email reaches the store; 500
 * without detail.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"
import { setFeatureRowReaderForTests } from "../../features/server.js"
import type { FeatureRow } from "../../features/registry.js"

const skip = mockModuleSkip()

let session: null | { user: { email?: string; roles: string[] } } = null
const calls: unknown[][] = []
let mode = "ok"

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", { namedExports: { auth0: { getSession: async () => session } } })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/codex/agencySummaryRepo", {
    namedExports: {
      loadAgencySummary: async (...args: unknown[]) => {
        calls.push(args)
        if (mode === "boom") throw new Error("secret detail")
        return { today: "2026-12-16", week_end: "2026-12-20", totals: {}, clients: [], people: [] }
      },
    },
  })
}

function row(key: string, enabled: boolean): FeatureRow {
  return { key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null }
}
async function withSwitches<T>(on: Record<string, boolean>, run: () => Promise<T>): Promise<T> {
  setFeatureRowReaderForTests(async () => new Map(Object.entries(on).map(([k, v]) => [k, row(k, v)])))
  try {
    return await run()
  } finally {
    setFeatureRowReaderForTests(null)
  }
}
const get = async () =>
  (await import("../../../app/api/codex/agency-summary/route.js")).GET(new Request("http://l/api/codex/agency-summary"))

test("auth chain, admins only, the viewer, and 500", { skip }, async () => {
  session = null
  await withSwitches({ codex_v2: true }, async () => {
    assert.equal((await get()).status, 401)
    session = { user: { email: "x@x.au", roles: ["client"] } }
    assert.equal((await get()).status, 403)
    session = { user: { roles: ["admin"] } }
    assert.equal((await get()).status, 401)
    assert.equal(calls.length, 0)
    session = { user: { email: "Luke@X.au", roles: ["admin"] } }
    const ok = await get()
    assert.equal(ok.status, 200)
    assert.equal(calls[0][0], "luke@x.au")
    mode = "boom"
    const boom = await get()
    assert.equal(boom.status, 500)
    assert.ok(!JSON.stringify(await boom.json()).includes("secret"))
    mode = "ok"
  })
})
