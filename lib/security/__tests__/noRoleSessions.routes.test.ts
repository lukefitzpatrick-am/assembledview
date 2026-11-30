/**
 * Routes that used to let a signed-in session with no role through refuse it
 * themselves, without relying on middleware. Admin keeps its access.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  getPrivateBlob: vi.fn(async () => ({ statusCode: 200, stream: new Response("x").body, blob: { contentType: "application/x" } })),
  checkClientMbaAccess: vi.fn(async () => ({ ok: true, isClient: false })),
  loadWebReportResponse: vi.fn(async () => ({ ok: true })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({ auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) } }))
vi.mock("@/lib/creative/getPrivateBlob", () => ({ getPrivateBlob: m.getPrivateBlob }))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({ checkClientMbaAccess: m.checkClientMbaAccess }))
vi.mock("@/lib/naming/parseNamingExportPath", () => ({
  parseNamingExportPath: () => ({ mba: "acme001", pathname: "naming/acme001/x.xlsx" }),
}))
vi.mock("@/lib/webReport/featureFlag", () => ({ isWebSearchFlagOn: async () => true, webSearchFlagBlocks: () => false }))
vi.mock("@/lib/webReport/visibility", () => ({ isWebReportPublished: async () => true }))
vi.mock("@/lib/webReport/loadPage", () => ({
  loadWebReportResponse: m.loadWebReportResponse,
  WebReportRangeError: class extends Error {},
}))
vi.mock("@/lib/pacing/pacingAuth", () => ({
  requirePacingAccess: async () => ({ ok: true, session: { user: m.user }, allowedClientIds: [] }),
}))
vi.mock("@/lib/api/auth0Management", () => ({ listAuth0UsersByClientSlug: vi.fn(), updateAuth0UserMetadata: vi.fn() }))
vi.mock("@/lib/data/readClients", () => ({ readClientById: vi.fn() }))

const NOROLE = { sub: "auth0|n", email: "allow@x.test", user_metadata: { role: "admin", client_slug: "acme" } }
const ADMIN = { sub: "auth0|a", email: "a@x.test", "https://assembledview.com/roles": ["admin"] }

const get = (url: string) => new NextRequest(`http://localhost${url}`)

describe("no-role sessions are refused by the route itself", () => {
  beforeEach(() => {
    m.getPrivateBlob.mockClear()
    m.loadWebReportResponse.mockClear()
    m.checkClientMbaAccess.mockClear()
  })

  it("naming export download checks the campaign for every non-admin session", async () => {
    const { GET } = await import("@/app/api/naming/exports/download/route")
    m.user = NOROLE
    m.checkClientMbaAccess.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }),
    } as never)
    expect((await GET(get("/api/naming/exports/download?path=x"))).status).toBe(403)
    expect(m.getPrivateBlob).not.toHaveBeenCalled()
  })

  it("web report: no role gets 404 before any data loads; admin still gets the report", async () => {
    const { GET } = await import("@/app/api/dashboard/[slug]/web-report/route")
    const ctx = { params: Promise.resolve({ slug: "acme" }) }
    m.user = NOROLE
    expect((await GET(get("/api/dashboard/acme/web-report"), ctx)).status).toBe(404)
    expect(m.loadWebReportResponse).not.toHaveBeenCalled()
    m.user = ADMIN
    await GET(get("/api/dashboard/acme/web-report"), ctx)
    expect(m.loadWebReportResponse).toHaveBeenCalledTimes(1)
  })

  it("relabel access is admin only", async () => {
    const { requireRelabelAccess } = await import("@/lib/pacing/relabel/auth")
    m.user = NOROLE
    const denied = await requireRelabelAccess(get("/api/pacing/relabels"))
    expect(denied.ok).toBe(false)
    expect(!denied.ok && denied.response.status).toBe(403)
    m.user = ADMIN
    expect((await requireRelabelAccess(get("/api/pacing/relabels"))).ok).toBe(true)
  })

  it("refresh-slug ignores the email allow list: admin role only", async () => {
    vi.stubEnv("ADMIN_EMAIL_ALLOWLIST", "allow@x.test")
    vi.resetModules()
    const { POST } = await import("@/app/api/admin/clients/refresh-slug/route")
    m.user = NOROLE
    const res = await POST(
      new NextRequest("http://localhost/api/admin/clients/refresh-slug", { method: "POST", body: "{}" }),
    )
    expect(res.status).toBe(403)
    vi.unstubAllEnvs()
  })
})
