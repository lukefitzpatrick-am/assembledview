/**
 * Pacing pack 3: Mark as actioned (0140), page opens (0141) and My campaigns.
 * Staff only (admin, never client), keyed on the login email, and the answer
 * before the tables exist.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  listActiveLineActions: vi.fn(async (..._a: unknown[]) => [] as unknown[] | null),
  createLineAction: vi.fn(async (..._a: unknown[]): Promise<Record<string, unknown>> => ({ status: "ok", mark: { id: 1 } })),
  undoLineAction: vi.fn(async (..._a: unknown[]) => "ok" as string),
  recordPacingPageOpen: vi.fn(async (..._a: unknown[]) => true),
  listMyCampaigns: vi.fn(async (..._a: unknown[]) => ({ mbas: ["krusty003"], followed: 1, owned: 0, followsReady: true })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/pacing/lines/lineActions.server", () => ({
  listActiveLineActions: m.listActiveLineActions,
  createLineAction: m.createLineAction,
  undoLineAction: m.undoLineAction,
}))
vi.mock("@/lib/pacing/pageOpens.server", () => ({ recordPacingPageOpen: m.recordPacingPageOpen }))
vi.mock("@/lib/pacing/myCampaigns.server", () => ({ listMyCampaigns: m.listMyCampaigns }))

import { GET, POST } from "../route"
import { POST as UNDO } from "../[id]/undo/route"
import { POST as OPEN } from "../../page-opens/route"
import { GET as MINE } from "../../my-campaigns/route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@krusty.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["krusty-krab"] }
const ADMIN_AND_CLIENT = { sub: "auth0|ac", email: "ac@krusty.test", [`${NS}/roles`]: ["admin", "client"] }
const ADMIN = { sub: "auth0|a", email: " Sam@Staff.test ", name: "Sam K", [`${NS}/roles`]: ["admin"] }

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost${url}`, {
    method: init?.method ?? "GET",
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } }),
  })

const markBody = { mbaNumber: "krusty003", lineItemId: "KRUSTY003SM1", issueKind: "behind" }

describe("pacing pack 3 routes", () => {
  beforeEach(() => {
    for (const fn of [m.listActiveLineActions, m.createLineAction, m.undoLineAction, m.recordPacingPageOpen, m.listMyCampaigns]) fn.mockClear()
    m.listActiveLineActions.mockResolvedValue([])
    m.createLineAction.mockResolvedValue({ status: "ok", mark: { id: 1 } })
    m.undoLineAction.mockResolvedValue("ok")
  })

  it("refuses clients, admin-and-client logins and signed-out callers, and never touches a store", async () => {
    for (const user of [CLIENT, ADMIN_AND_CLIENT]) {
      m.user = user
      expect((await GET(req("/api/pacing/line-actions"))).status).toBe(403)
      expect((await POST(req("/api/pacing/line-actions", { method: "POST", body: markBody }))).status).toBe(403)
      expect((await UNDO(req("/api/pacing/line-actions/1/undo", { method: "POST" }), { params: Promise.resolve({ id: "1" }) })).status).toBe(403)
      expect((await OPEN(req("/api/pacing/page-opens", { method: "POST", body: { page: "today" } }))).status).toBe(403)
      expect((await MINE(req("/api/pacing/my-campaigns"))).status).toBe(403)
    }
    m.user = null
    expect((await GET(req("/api/pacing/line-actions"))).status).toBe(401)
    for (const fn of [m.listActiveLineActions, m.createLineAction, m.undoLineAction, m.recordPacingPageOpen, m.listMyCampaigns]) {
      expect(fn).not.toHaveBeenCalled()
    }
  })

  it("marks as the login email with the session name, and validates the issue", async () => {
    m.user = ADMIN
    const res = await POST(req("/api/pacing/line-actions", { method: "POST", body: markBody }))
    expect(res.status).toBe(201)
    expect(m.createLineAction).toHaveBeenCalledWith(
      expect.objectContaining({ mbaNumber: "krusty003", lineItemId: "KRUSTY003SM1", issueKind: "behind", email: "sam@staff.test", name: "Sam K" }),
    )
    expect((await POST(req("/api/pacing/line-actions", { method: "POST", body: { ...markBody, issueKind: "nope" } }))).status).toBe(400)
  })

  it("reads marks for the view day and says when 0140 has not run", async () => {
    m.user = ADMIN
    await GET(req("/api/pacing/line-actions?asOfDate=2026-12-08"))
    expect(m.listActiveLineActions).toHaveBeenCalledWith("2026-12-08")
    m.listActiveLineActions.mockResolvedValue(null)
    expect(await (await GET(req("/api/pacing/line-actions"))).json()).toEqual({ ready: false, marks: [] })
    m.createLineAction.mockResolvedValue({ status: "missing_table" })
    expect((await POST(req("/api/pacing/line-actions", { method: "POST", body: markBody }))).status).toBe(503)
  })

  it("undoes by id and rejects a bad id", async () => {
    m.user = ADMIN
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
    expect((await UNDO(req("/api/pacing/line-actions/7/undo", { method: "POST" }), ctx("7"))).status).toBe(200)
    expect(m.undoLineAction).toHaveBeenCalledWith(7, "sam@staff.test")
    expect((await UNDO(req("/api/pacing/line-actions/x/undo", { method: "POST" }), ctx("x"))).status).toBe(400)
  })

  it("counts a known page only, and never fails the page", async () => {
    m.user = ADMIN
    expect((await OPEN(req("/api/pacing/page-opens", { method: "POST", body: { page: "today" } }))).status).toBe(204)
    expect(m.recordPacingPageOpen).toHaveBeenCalledWith("sam@staff.test", "today")
    expect((await OPEN(req("/api/pacing/page-opens", { method: "POST", body: { page: "portfolio" } }))).status).toBe(400)
    m.recordPacingPageOpen.mockRejectedValueOnce(new Error("db down"))
    expect((await OPEN(req("/api/pacing/page-opens", { method: "POST", body: { page: "lines" } }))).status).toBe(204)
  })

  it("lists my campaigns for the login", async () => {
    m.user = ADMIN
    const res = await MINE(req("/api/pacing/my-campaigns"))
    expect(await res.json()).toEqual({ mbas: ["krusty003"], followed: 1, owned: 0, followsReady: true })
    expect(m.listMyCampaigns).toHaveBeenCalledWith("sam@staff.test")
  })
})
