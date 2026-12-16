/**
 * Client stars (0176): staff only, keyed on the follow identity, and the
 * answer before the table exists.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  setClientStar: vi.fn(async (..._a: unknown[]): Promise<{ status: string }> => ({ status: "ok" })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/clientFollows/store.server", () => ({ setClientStar: m.setClientStar }))
vi.mock("@/lib/campaignFollows/store.server", () => ({
  followIdentity: async (login: string) => login.trim().toLowerCase(),
}))

import { DELETE, PUT } from "../route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@acme.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["acme"] }
const ADMIN = { sub: "auth0|a", email: " A@Staff.test ", [`${NS}/roles`]: ["admin"] }
const ADMIN_NO_EMAIL = { sub: "auth0|x", [`${NS}/roles`]: ["admin"] }

function call(fn: typeof PUT, id = "7", method = "PUT") {
  return fn(new NextRequest(`http://localhost/api/clients/${id}/follow`, { method }), { params: Promise.resolve({ id }) })
}

describe("/api/clients/[id]/follow", () => {
  beforeEach(() => {
    m.setClientStar.mockReset().mockResolvedValue({ status: "ok" })
  })

  it("refuses a client and a signed-out caller, and never touches the store", async () => {
    m.user = CLIENT
    expect((await call(PUT)).status).toBe(403)
    expect((await call(DELETE, "7", "DELETE")).status).toBe(403)
    m.user = null
    expect((await call(PUT)).status).toBe(401)
    expect(m.setClientStar).not.toHaveBeenCalled()
  })

  it("stars and unstars as the login email, lower case", async () => {
    m.user = ADMIN
    const res = await call(PUT)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ client_id: 7, starred: true })
    expect(m.setClientStar).toHaveBeenCalledWith(7, "a@staff.test", true)
    await call(DELETE, "7", "DELETE")
    expect(m.setClientStar).toHaveBeenLastCalledWith(7, "a@staff.test", false)
  })

  it("rejects a bad id, a session with no email, an unknown client, and answers 503 before 0176", async () => {
    m.user = ADMIN
    expect((await call(PUT, "7x")).status).toBe(400)
    expect((await call(PUT, "0")).status).toBe(400)
    m.user = ADMIN_NO_EMAIL
    expect((await call(PUT)).status).toBe(401)
    m.user = ADMIN
    m.setClientStar.mockResolvedValue({ status: "not_found" })
    expect((await call(PUT)).status).toBe(404)
    m.setClientStar.mockResolvedValue({ status: "missing_table" })
    expect((await call(PUT)).status).toBe(503)
  })
})
