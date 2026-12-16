/**
 * Meta ad builder phase 1 routes: staff only (admin, never a client), the build
 * is validated before saving, 503 before SQL 0180, and the bulk sheet is refused
 * while the build has errors. The real requireRole and rbac run; the session and
 * the store are mocked. Nothing here talks to Meta.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { seedSpec, type PlanMetaLine } from "@/lib/meta/builder"
import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()
const ROLES = "https://assembledview.com/roles"

let sessionUser: Record<string, unknown> | null = null
const lines: PlanMetaLine[] = [
  { lineItemId: "krusty012sm1", platformCode: "fbig", targeting: "prospecting", netMediaCents: 100_000, start: "2027-01-01", end: "2027-01-31" },
]
const plan = { versionNumber: 3, globals: { client: "krusty_krab", campaign: "patty_launch" }, lines }
let saveResult: "ok" | "missing_table" = "ok"
let savedBuild: unknown = null
const saveMock = mock.fn(async () => saveResult)

if (typeof mock.module === "function") {
  await mock.module("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => (sessionUser ? { user: sessionUser } : null) } },
  })
  await mock.module("@/lib/audit/adminAudit", { namedExports: { withAdminAudit: <T,>(h: T) => h } })
  await mock.module("@/lib/meta/builderStore.server", {
    namedExports: {
      readMetaBuildPlan: async () => plan,
      readMetaBuild: async () => savedBuild,
      readMetaProfile: async () => ({ settings: (await import("@/lib/meta/builder")).ASSEMBLED_DEFAULTS, updatedBy: null, updatedAt: null }),
      saveMetaBuild: saveMock,
      saveMetaProfile: async () => "ok",
    },
  })
}

const route = skip ? null : await import("../meta-ads/route")
const sheet = skip ? null : await import("../meta-ads/bulk-sheet/route")
const ctx = { params: Promise.resolve({ mba_number: "KRUSTY012" }) }
const url = "http://localhost/api/mediaplans/mba/KRUSTY012/meta-ads"
const put = (body: unknown) =>
  route!.PUT(new NextRequest(url, { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), ctx)

test("no session is 401, a client (even with admin) is 403, nothing saved", { skip }, async () => {
  sessionUser = null
  assert.equal((await route!.GET(new NextRequest(url), ctx)).status, 401)
  sessionUser = { email: "c@x.example", [ROLES]: ["admin", "client"] }
  assert.equal((await route!.GET(new NextRequest(url), ctx)).status, 403)
  assert.equal((await put({ spec: seedSpec(lines), versionNumber: 3 })).status, 403)
  assert.equal((await sheet!.GET(new NextRequest(url + "/bulk-sheet"), ctx)).status, 403)
  assert.equal(saveMock.mock.callCount(), 0)
})

test("admin reads the plan; a bad build is 400; before 0180 save is 503", { skip }, async () => {
  sessionUser = { email: "A@x.example", [ROLES]: ["admin"] }
  const res = await route!.GET(new NextRequest(url), ctx)
  assert.equal(res.status, 200)
  const body = (await res.json()) as { tablesReady: boolean; build: unknown }
  assert.equal(body.build, null)
  assert.equal(body.tablesReady, true)
  assert.equal((await put({ spec: { campaigns: "x" }, versionNumber: 3 })).status, 400)
  assert.equal((await put({ spec: seedSpec(lines), versionNumber: 0 })).status, 400)
  saveResult = "missing_table"
  assert.equal((await put({ spec: seedSpec(lines), versionNumber: 3 })).status, 503)
  saveResult = "ok"
  assert.equal((await put({ spec: seedSpec(lines), versionNumber: 3 })).status, 200)
  const call = saveMock.mock.calls.at(-1)!.arguments as unknown as [string, unknown, number, string]
  assert.equal(call[0], "krusty012")
  assert.equal(call[3], "a@x.example")
})

test("bulk sheet: 404 with no build, 422 while it has errors, CSV when clean", { skip }, async () => {
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  savedBuild = null
  assert.equal((await sheet!.GET(new NextRequest(url + "/bulk-sheet"), ctx)).status, 404)
  const spec = seedSpec(lines) // ad set with no ads: a warning, not an error
  savedBuild = { spec, versionNumber: 3, updatedBy: "a", updatedAt: "" }
  spec.adSets[0]!.lineItemId = "gone"
  assert.equal((await sheet!.GET(new NextRequest(url + "/bulk-sheet"), ctx)).status, 422)
  spec.adSets[0]!.lineItemId = "krusty012sm1"
  spec.ads.push({ key: "a1", adType: "image", content: "hero", date: "161226", primaryText: "Hi", headline: "Hey", description: "", cta: "LEARN_MORE", url: "https://k.example/", adSetKeys: [spec.adSets[0]!.key] })
  const res = await sheet!.GET(new NextRequest(url + "/bulk-sheet"), ctx)
  assert.equal(res.status, 200)
  assert.match(res.headers.get("Content-Type") ?? "", /text\/csv/)
  assert.equal((await res.text()).trim().split("\r\n").length, 2)
})

test("Assembled defaults: admins only, values checked before saving", { skip }, async () => {
  const defaults = await import("@/app/api/admin/meta-defaults/route")
  const { ASSEMBLED_DEFAULTS } = await import("@/lib/meta/builder")
  const putDefaults = (settings: unknown) =>
    defaults.PUT(new NextRequest("http://localhost/api/admin/meta-defaults", { method: "PUT", body: JSON.stringify({ settings }) }))
  sessionUser = { email: "c@x.example", [ROLES]: ["client"] }
  assert.equal((await putDefaults(ASSEMBLED_DEFAULTS)).status, 403)
  sessionUser = { email: "a@x.example", [ROLES]: ["admin"] }
  assert.equal((await putDefaults({ ...ASSEMBLED_DEFAULTS, attribution: "28d" })).status, 400)
  assert.equal((await putDefaults(ASSEMBLED_DEFAULTS)).status, 200)
})
