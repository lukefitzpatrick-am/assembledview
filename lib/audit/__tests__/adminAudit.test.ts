import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/db", () => ({ getDb: () => ({ execute: async () => undefined }) }))
vi.mock("@/lib/auth0", () => ({ auth0: { getSession: async () => null } }))
vi.mock("@/lib/db/markers", () => ({ isMarkerApplied: async () => false }))

import { recordAdminWrite, setAdminAuditDepsForTests, withAdminAudit, type AdminAuditRow } from "../adminAudit"

const rows: AdminAuditRow[] = []
function useDeps(over: { marker?: boolean; actor?: { sub: string; email: string | null } | null; fail?: boolean } = {}) {
  rows.length = 0
  setAdminAuditDepsForTests({
    markerApplied: async () => over.marker ?? true,
    actorOf: async () => (over.actor === undefined ? { sub: "auth0|luke", email: "luke@example.com" } : over.actor),
    insert: async (row) => {
      if (over.fail) throw new Error("db down")
      rows.push(row)
    },
  })
}

afterEach(() => setAdminAuditDepsForTests(null))

const req = (method: string, url = "http://localhost/api/clients/42?x=1") => new Request(url, { method })
const ctx = { params: Promise.resolve({ id: "42" }) }

describe("withAdminAudit", () => {
  it("records who, method, path without query, route ids and status after the handler", async () => {
    useDeps()
    const handler = withAdminAudit(async (_r: Request, _c: typeof ctx) => new Response(null, { status: 204 }))
    const res = await handler(req("PATCH"), ctx)
    expect(res.status).toBe(204)
    expect(rows).toEqual([
      { actorSub: "auth0|luke", actorEmail: "luke@example.com", method: "PATCH", path: "/api/clients/42", target: { id: "42" }, status: 204 },
    ])
  })

  it("records a refused or failed change with its status, and a throw as 500 before rethrowing", async () => {
    useDeps()
    await withAdminAudit(async () => new Response(null, { status: 403 }))(req("DELETE"))
    await expect(withAdminAudit(async () => { throw new Error("boom") })(req("POST"))).rejects.toThrow("boom")
    expect(rows.map((r) => r.status)).toEqual([403, 500])
    expect(rows[1]?.target).toBeNull()
  })

  it("a failed audit write never blocks the change (Q79)", async () => {
    useDeps({ fail: true })
    const res = await withAdminAudit(async () => new Response("ok", { status: 200 }))(req("POST"))
    expect(res.status).toBe(200)
  })

  it("writes nothing before 0136 runs, for reads, or with no session", async () => {
    useDeps({ marker: false })
    expect(await recordAdminWrite(req("POST"), undefined, 200)).toBe(false)
    useDeps()
    expect(await recordAdminWrite(req("GET"), undefined, 200)).toBe(false)
    useDeps({ actor: null })
    expect(await recordAdminWrite(req("POST"), undefined, 200)).toBe(false)
    expect(rows).toEqual([])
  })
})
