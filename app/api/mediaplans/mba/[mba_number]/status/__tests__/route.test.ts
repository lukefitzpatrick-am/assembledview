/**
 * SEC-B (C-450): campaign status is a staff-only commercial control.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  writeCampaignStatus: vi.fn(async (_mba: string, status: string) => ({ mba_number: "acme001", campaign_status: status })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({
  checkClientMbaAccess: vi.fn(async () => ({ ok: true, isClient: true })),
}))
vi.mock("@/lib/data/writeCampaignStatus", () => ({
  writeCampaignStatus: m.writeCampaignStatus,
  CampaignStatusWriteError: class extends Error {},
}))

import { PATCH } from "../route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@acme.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["acme"] }
const ADMIN = { sub: "auth0|a", email: "a@staff.test", [`${NS}/roles`]: ["admin"] }
const NOROLE = { sub: "auth0|n", email: "n@x.test" }

function patch(status: string) {
  return PATCH(
    new NextRequest("http://localhost/api/mediaplans/mba/acme001/status", {
      method: "PATCH",
      body: JSON.stringify({ status }),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ mba_number: "acme001" }) },
  )
}

describe("PATCH /api/mediaplans/mba/[mba_number]/status", () => {
  beforeEach(() => m.writeCampaignStatus.mockClear())

  it("refuses a client, even on their own campaign, and a session with no role", async () => {
    for (const user of [CLIENT, NOROLE]) {
      m.user = user
      expect((await patch("cancelled")).status).toBe(403)
    }
    expect(m.writeCampaignStatus).not.toHaveBeenCalled()
  })

  it("lets staff change status", async () => {
    m.user = ADMIN
    expect((await patch("booked")).status).toBe(200)
    expect(m.writeCampaignStatus).toHaveBeenCalledWith("acme001", "booked")
  })
})
