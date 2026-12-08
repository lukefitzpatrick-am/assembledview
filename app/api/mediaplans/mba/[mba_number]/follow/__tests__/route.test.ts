/**
 * Campaign follows (0138): staff only, keyed on the login email, and the
 * answer before the table exists.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  setCampaignFollow: vi.fn(async (..._a: unknown[]): Promise<{ status: string; mba?: string }> => ({ status: "ok", mba: "ACME001" })),
  listCampaignFollowers: vi.fn(async (..._a: unknown[]) => ["a@staff.test"] as string[] | null),
  listFollowedMbas: vi.fn(async (..._a: unknown[]) => ["acme001"] as string[] | null),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/campaignFollows/store.server", () => ({
  setCampaignFollow: m.setCampaignFollow,
  listCampaignFollowers: m.listCampaignFollowers,
  listFollowedMbas: m.listFollowedMbas,
  followIdentity: async (login: string) => login.trim().toLowerCase(),
}))

import { DELETE, GET, PUT } from "../route"
import { GET as LIST } from "../../../../follows/route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@acme.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["acme"] }
const ADMIN = { sub: "auth0|a", email: " A@Staff.test ", [`${NS}/roles`]: ["admin"] }
const ADMIN_NO_EMAIL = { sub: "auth0|x", [`${NS}/roles`]: ["admin"] }

function call(fn: typeof GET, mba = "acme001", method = "GET") {
  return fn(new NextRequest(`http://localhost/api/mediaplans/mba/${mba}/follow`, { method }), {
    params: Promise.resolve({ mba_number: mba }),
  })
}

describe("/api/mediaplans/mba/[mba_number]/follow", () => {
  beforeEach(() => {
    m.setCampaignFollow.mockReset().mockResolvedValue({ status: "ok", mba: "ACME001" })
    m.listCampaignFollowers.mockReset().mockResolvedValue(["a@staff.test"])
    m.listFollowedMbas.mockReset().mockResolvedValue(["acme001"])
  })

  it("refuses a client and a signed-out caller, and never touches the store", async () => {
    m.user = CLIENT
    for (const fn of [GET, PUT, DELETE]) expect((await call(fn)).status).toBe(403)
    expect((await LIST(new NextRequest("http://localhost/api/mediaplans/follows"))).status).toBe(403)
    m.user = null
    expect((await call(PUT)).status).toBe(401)
    expect(m.setCampaignFollow).not.toHaveBeenCalled()
    expect(m.listCampaignFollowers).not.toHaveBeenCalled()
    expect(m.listFollowedMbas).not.toHaveBeenCalled()
  })

  it("follows and unfollows as the login email, lower case", async () => {
    m.user = ADMIN
    const res = await call(PUT, "acme001", "PUT")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ mba_number: "ACME001", me: "a@staff.test", following: true, followers: ["a@staff.test"] })
    expect(m.listCampaignFollowers).toHaveBeenCalledWith("ACME001")
    expect(m.setCampaignFollow).toHaveBeenCalledWith("acme001", "a@staff.test", true)
    await call(DELETE, "acme001", "DELETE")
    expect(m.setCampaignFollow).toHaveBeenLastCalledWith("acme001", "a@staff.test", false)
  })

  it("rejects a bad MBA, a session with no email, and an unknown campaign", async () => {
    m.user = ADMIN
    expect((await call(PUT, "../x", "PUT")).status).toBe(400)
    m.user = ADMIN_NO_EMAIL
    expect((await call(PUT, "acme001", "PUT")).status).toBe(401)
    m.user = ADMIN
    m.setCampaignFollow.mockResolvedValue({ status: "not_found" })
    expect((await call(PUT, "nope001", "PUT")).status).toBe(404)
  })

  it("answers 503 before 0138, and the list still loads empty", async () => {
    m.user = ADMIN
    m.setCampaignFollow.mockResolvedValue({ status: "missing_table" })
    expect((await call(PUT, "acme001", "PUT")).status).toBe(503)
    m.listCampaignFollowers.mockResolvedValue(null)
    expect((await call(GET)).status).toBe(503)
    m.listFollowedMbas.mockResolvedValue(null)
    const list = await LIST(new NextRequest("http://localhost/api/mediaplans/follows"))
    expect(await list.json()).toEqual({ mbas: [], ready: false })
    expect(m.listFollowedMbas).toHaveBeenCalledWith("a@staff.test")
  })
})
