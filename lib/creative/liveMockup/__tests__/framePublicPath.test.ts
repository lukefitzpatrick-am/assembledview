/**
 * C-310: middleware lets the signed creative frame through with no session.
 * Only GET on `/api/creative-assets/<id>/frame` with `exp` and `sig`; the
 * route verifies the signature. Anything near it stays 401.
 */
import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth0", () => ({
  auth0: {
    middleware: vi.fn(async () => undefined),
    getSession: vi.fn(async () => null),
  },
}))

import { middleware } from "../../../../middleware"

const BASE = "http://localhost:3000"

describe("signed creative frame path", () => {
  it("passes GET /api/creative-assets/<id>/frame?exp=&sig= with no session", async () => {
    const response = await middleware(new NextRequest(`${BASE}/api/creative-assets/42/frame?exp=1&sig=ab`))
    expect(response.headers.get("x-middleware-next")).toBe("1")
  })

  it.each([
    ["no sig", "GET", "/api/creative-assets/42/frame?exp=1"],
    ["no exp", "GET", "/api/creative-assets/42/frame?sig=ab"],
    ["POST", "POST", "/api/creative-assets/42/frame?exp=1&sig=ab"],
    ["non-numeric id", "GET", "/api/creative-assets/abc/frame?exp=1&sig=ab"],
    ["zero id", "GET", "/api/creative-assets/0/frame?exp=1&sig=ab"],
    ["sibling route", "GET", "/api/creative-assets/42?exp=1&sig=ab"],
    ["deeper path", "GET", "/api/creative-assets/42/frame/x?exp=1&sig=ab"],
    ["prefix path", "GET", "/api/x/api/creative-assets/42/frame?exp=1&sig=ab"],
  ])("refuses %s with no session", async (_label, method, path) => {
    const response = await middleware(new NextRequest(`${BASE}${path}`, { method }))
    expect(response.status).toBe(401)
  })
})
