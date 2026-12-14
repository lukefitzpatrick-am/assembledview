/** Q370-Q376: the client hub's Media and results. Admin only (Q374: staff only for now). */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  clientIdForSlug: vi.fn(async (..._a: unknown[]) => 42 as number | null),
  loadMediaResults: vi.fn(async (..._a: unknown[]) => ({ results: null, ga4: { connected: false, rows: [] } })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/clients/mediaResults.server", () => ({
  clientIdForSlug: m.clientIdForSlug,
  loadMediaResults: m.loadMediaResults,
}))

import { GET } from "../route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@krusty.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["krusty-krab"] }
const ADMIN = { sub: "auth0|a", email: "sam@staff.test", [`${NS}/roles`]: ["admin"] }
const call = (query: string) =>
  GET(new NextRequest(new URL(`http://localhost/api/dashboard/krusty-krab/media-results?${query}`)), {
    params: Promise.resolve({ slug: "krusty-krab" }),
  })

describe("GET /api/dashboard/[slug]/media-results", () => {
  beforeEach(() => {
    m.user = null
    m.clientIdForSlug.mockClear()
    m.loadMediaResults.mockClear()
  })

  it("refuses clients, even for their own slug, and signed-out callers", async () => {
    m.user = CLIENT
    expect((await call("from=2026-07-01&to=2026-11-30")).status).toBe(403)
    m.user = null
    expect((await call("from=2026-07-01&to=2026-11-30")).status).toBe(401)
    expect(m.loadMediaResults).not.toHaveBeenCalled()
  })

  it("refuses a bad or too long range", async () => {
    m.user = ADMIN
    expect((await call("from=2026-07-01")).status).toBe(400)
    expect((await call("from=2026-12-01&to=2026-11-01")).status).toBe(400)
    expect((await call("from=2022-07-01&to=2026-11-30")).status).toBe(400)
  })

  it("loads the client's results for the range", async () => {
    m.user = ADMIN
    const res = await call("from=2026-07-01&to=2026-11-30")
    expect(res.status).toBe(200)
    expect(m.clientIdForSlug).toHaveBeenCalledWith("krusty-krab")
    expect(m.loadMediaResults).toHaveBeenCalledWith({ clientId: 42, window: { from: "2026-07-01", to: "2026-11-30" } })
  })

  it("answers a range wholly in the future with no results, without reading", async () => {
    m.user = ADMIN
    const res = await call("from=2099-07-01&to=2100-06-30")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results: null, ga4: { connected: false, rows: [] } })
    expect(m.loadMediaResults).not.toHaveBeenCalled()
  })

  it("is not found for an unknown client", async () => {
    m.user = ADMIN
    m.clientIdForSlug.mockResolvedValueOnce(null)
    expect((await call("from=2026-07-01&to=2026-11-30")).status).toBe(404)
  })
})
