/**
 * SEC-B: creative performance is scoped to the caller's own campaigns, whatever
 * the switch says (C-449).
 */
import { NextRequest, NextResponse } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  ownMbas: ["acme001"] as string[],
  getCreativePerformance: vi.fn(async () => []),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/creative/performance/featureFlag", () => ({
  isCreativePerformanceEnabled: vi.fn(async () => true),
}))
vi.mock("@/lib/creative/performance/getCreativePerformance", () => ({
  getCreativePerformance: m.getCreativePerformance,
}))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({
  checkClientMbaAccess: vi.fn(async (_req: unknown, mba: string) =>
    m.ownMbas.includes(mba.toLowerCase())
      ? { ok: true, isClient: true }
      : { ok: false, response: NextResponse.json({ error: "forbidden" }, { status: 403 }) },
  ),
}))

import { GET } from "../route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@acme.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["acme"] }
const ADMIN = { sub: "auth0|a", email: "a@staff.test", [`${NS}/roles`]: ["admin"] }
const NOROLE = { sub: "auth0|n", email: "n@x.test" }

function call(slug: string, mba: string) {
  return GET(
    new NextRequest(`http://localhost/api/dashboard/${slug}/${mba}/creative?from=2026-11-01&to=2026-11-28`),
    { params: Promise.resolve({ slug, mba_number: mba }) },
  )
}

describe("GET /api/dashboard/[slug]/[mba_number]/creative", () => {
  beforeEach(() => {
    m.getCreativePerformance.mockClear()
  })

  it("serves a client their own campaign", async () => {
    m.user = CLIENT
    expect((await call("acme", "acme001")).status).toBe(200)
  })

  it("refuses a client another client's campaign under their own slug", async () => {
    m.user = CLIENT
    expect((await call("acme", "other001")).status).toBe(404)
    expect((await call("other", "other001")).status).toBe(404)
    expect(m.getCreativePerformance).not.toHaveBeenCalled()
  })

  it("refuses a session with no role", async () => {
    m.user = NOROLE
    expect((await call("acme", "acme001")).status).toBe(404)
    expect(m.getCreativePerformance).not.toHaveBeenCalled()
  })

  it("keeps staff unscoped", async () => {
    m.user = ADMIN
    expect((await call("other", "other001")).status).toBe(200)
  })
})
