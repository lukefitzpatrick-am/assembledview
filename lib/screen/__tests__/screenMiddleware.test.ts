import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth0", () => ({
  auth0: {
    middleware: vi.fn(async () => undefined),
    getSession: vi.fn(async () => null),
  },
}))

import { middleware } from "../../../middleware"

describe("wall screen public paths (D6)", () => {
  it("passes the screen page, feed and creative previews with no session", async () => {
    for (const path of ["/screen/1.abc", "/api/screen/1.abc/feed", "/api/screen/1.abc/creative/0", "/api/screen/1.abc/creative/3"]) {
      const response = await middleware(new NextRequest(`http://localhost:3000${path}`))
      expect(response.headers.get("location")).toBeNull()
      expect(response.headers.get("x-middleware-next")).toBe("1")
    }
  })

  it("still gates the admin links API and other screen paths", async () => {
    const api = await middleware(new NextRequest("http://localhost:3000/api/admin/screen-links"))
    expect(api.status).toBe(401)
    const page = await middleware(new NextRequest("http://localhost:3000/screen"))
    expect(page.headers.get("location")).toContain("/auth/login")
    for (const path of ["/api/screen/1.abc/creative/4", "/api/screen/1.abc/creative/x", "/api/screen/1.abc/other"]) {
      const res = await middleware(new NextRequest(`http://localhost:3000${path}`))
      expect(res.headers.get("x-middleware-next")).not.toBe("1")
    }
  })
})
