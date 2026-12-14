/** Q372: the sidebar's followed clients. Staff only, keyed on the login email. */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  listMyClientIds: vi.fn(async (..._a: unknown[]) => [7, 12]),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/pacing/myCampaigns.server", () => ({ listMyClientIds: m.listMyClientIds }))

import { GET } from "../route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@krusty.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["krusty-krab"] }
const ADMIN = { sub: "auth0|a", email: " Sam@Staff.test ", [`${NS}/roles`]: ["admin"] }
const req = () => new NextRequest(new URL("http://localhost/api/pacing/my-clients"))

describe("GET /api/pacing/my-clients", () => {
  beforeEach(() => {
    m.user = null
    m.listMyClientIds.mockClear()
  })

  it("refuses clients and signed-out callers", async () => {
    m.user = CLIENT
    expect((await GET(req())).status).toBe(403)
    m.user = null
    expect((await GET(req())).status).toBe(401)
    expect(m.listMyClientIds).not.toHaveBeenCalled()
  })

  it("lists the client ids of my campaigns", async () => {
    m.user = ADMIN
    const res = await GET(req())
    expect(await res.json()).toEqual({ clientIds: [7, 12] })
    expect(m.listMyClientIds).toHaveBeenCalledWith("sam@staff.test")
  })
})
