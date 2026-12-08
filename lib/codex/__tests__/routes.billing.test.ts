/**
 * GET /api/codex/billing (work view billing figure). codex_v2 and
 * codex_work_views 404 before auth, session 401, non-Codex 403, a Codex role
 * that is not admin 403, bad MBA 400, unknown 404; the C-405 switch reaches
 * the reader; 500 without detail.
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
  await mock.module!("@/lib/codex/shadowRoles", {
    namedExports: {
      CODEX_SHADOW_ROLES: ["admin", "manager"],
      userHasCodexShadowAccess: (roles: string[]) => roles.includes("admin") || roles.includes("manager"),
    },
  })
  await mock.module!("@/lib/finance/mbaInvoiced.server", {
    namedExports: {
      readMbaInvoiced: async (...args: unknown[]) => {
        calls.push(args)
        if (mode === "boom") throw new Error("secret detail")
        if (args[0] === "NOPE001") return null
        return { mba_number: "GOLF025", published: true, invoiced_cents: 1, plan_total_cents: 2, invoiced_pct: 50, above_plan_cents: 0 }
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
const get = async (qs = "") => (await import("../../../app/api/codex/billing/route.js")).GET(new Request(`http://l/api/codex/billing${qs}`))

test("switches, admin only, MBA checks, the C-405 switch and 500", { skip }, async () => {
  session = null
  for (const off of ["codex_v2", "codex_work_views"]) {
    await withSwitches({ codex_v2: true, codex_work_views: true, [off]: false }, async () => {
      assert.equal((await get("?mba=GOLF025")).status, 404, off)
    })
  }
  await withSwitches({ codex_v2: true, codex_work_views: true, billed_xero_by_client_month: false }, async () => {
    assert.equal((await get("?mba=GOLF025")).status, 401)
    session = { user: { email: "x@x.au", roles: ["client"] } }
    assert.equal((await get("?mba=GOLF025")).status, 403)
    session = { user: { email: "m@x.au", roles: ["manager"] } }
    assert.equal((await get("?mba=GOLF025")).status, 403, "Codex but not admin")
    assert.equal(calls.length, 0)
    session = { user: { email: "a@x.au", roles: ["admin"] } }
    assert.equal((await get()).status, 400)
    assert.equal((await get("?mba=NOPE001")).status, 404)
    const ok = await get("?mba=GOLF025")
    assert.equal(ok.status, 200)
    assert.equal(((await ok.json()) as { invoiced_pct: number }).invoiced_pct, 50)
    assert.deepEqual(calls.at(-1), ["GOLF025", { attributeByClientMonth: false }])
    mode = "boom"
    const boom = await get("?mba=GOLF025")
    assert.equal(boom.status, 500)
    assert.ok(!JSON.stringify(await boom.json()).includes("secret"))
    mode = "ok"
  })
  await withSwitches({ codex_v2: true, codex_work_views: true, billed_xero_by_client_month: true }, async () => {
    await get("?mba=GOLF025")
    assert.deepEqual(calls.at(-1), ["GOLF025", { attributeByClientMonth: true }])
  })
})
