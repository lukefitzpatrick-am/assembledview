/**
 * GET /api/pacing/lines with stored lines (0142): admin reads today's stored
 * lines without a build; on a miss it builds and stores, but only for today;
 * a scoped user always builds live and never reads or writes the store.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  readLineSnapshot: vi.fn(async (..._a: unknown[]): Promise<{ lines: unknown[]; generatedAt: string } | null> => null),
  storeLineSnapshot: vi.fn(async (..._a: unknown[]) => {}),
  buildPacingLines: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => [{ lineItemId: "live", metrics: [1], fixedCostFrom: "x" }]),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/pacing/lines/lineSnapshotStore", () => ({
  readLineSnapshot: m.readLineSnapshot,
  storeLineSnapshot: m.storeLineSnapshot,
}))
vi.mock("@/lib/pacing/lines/buildPacingLines", () => ({ buildPacingLines: m.buildPacingLines }))
vi.mock("@/lib/pacing/scope/resolveClientSlugs", () => ({ resolveClientSlugs: async () => ["krusty-krab"] }))

import { resolveAdminPacingDays } from "@/lib/pacing/countTo"
import { GET } from "../route"

const NS = "https://assembledview.com"
const ADMIN = { sub: "auth0|a", email: "sam@staff.test", [`${NS}/roles`]: ["admin"] }
const CLIENT = { sub: "auth0|c", email: "c@krusty.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["krusty-krab"] }
const req = (qs = "") => new NextRequest(`http://localhost/api/pacing/lines${qs}`)

describe("GET /api/pacing/lines stored lines", () => {
  beforeEach(() => {
    for (const fn of [m.readLineSnapshot, m.storeLineSnapshot, m.buildPacingLines]) fn.mockClear()
    m.readLineSnapshot.mockResolvedValue(null)
  })

  it("admin gets today's stored lines without a build", async () => {
    m.user = ADMIN
    m.readLineSnapshot.mockResolvedValue({ lines: [{ lineItemId: "stored" }], generatedAt: "2026-12-07T21:00:00Z" })
    const { asOfDate, countToDate } = resolveAdminPacingDays(null)
    const res = await GET(req())
    expect(m.readLineSnapshot).toHaveBeenCalledWith({ scopeKey: "all", asOfDate, countToDate })
    expect(res.status).toBe(200)
    expect((await res.json()).lines).toEqual([{ lineItemId: "stored" }])
    expect(m.buildPacingLines).not.toHaveBeenCalled()
    expect(m.storeLineSnapshot).not.toHaveBeenCalled()
  })

  it("?stored=1 never builds: 204 on a miss, the stored lines on a hit", async () => {
    m.user = ADMIN
    const miss = await GET(req("?stored=1"))
    expect(miss.status).toBe(204)
    expect(m.buildPacingLines).not.toHaveBeenCalled()
    expect(m.storeLineSnapshot).not.toHaveBeenCalled()
    m.readLineSnapshot.mockResolvedValue({ lines: [{ lineItemId: "stored" }], generatedAt: "2026-12-07T21:00:00Z" })
    const hit = await GET(req("?stored=1"))
    expect((await hit.json()).lines).toEqual([{ lineItemId: "stored" }])
  })

  it("admin miss builds live and stores today's lines", async () => {
    m.user = ADMIN
    const { asOfDate, countToDate } = resolveAdminPacingDays(null)
    await GET(req())
    expect(m.buildPacingLines).toHaveBeenCalledOnce()
    expect(m.storeLineSnapshot).toHaveBeenCalledWith(expect.objectContaining({ scopeKey: "all", asOfDate, countToDate }))
  })

  it("admin miss on an earlier day builds live and stores nothing", async () => {
    m.user = ADMIN
    await GET(req("?asOfDate=2026-11-02"))
    expect(m.readLineSnapshot).toHaveBeenCalledWith(expect.objectContaining({ asOfDate: "2026-11-02" }))
    expect(m.buildPacingLines).toHaveBeenCalledOnce()
    expect(m.storeLineSnapshot).not.toHaveBeenCalled()
  })

  it("a scoped user builds live, never touches the store, and gets no staff metrics", async () => {
    m.user = CLIENT
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect((await res.json()).lines).toEqual([{ lineItemId: "live", metrics: [] }])
    expect(m.readLineSnapshot).not.toHaveBeenCalled()
    expect(m.storeLineSnapshot).not.toHaveBeenCalled()
  })
})
