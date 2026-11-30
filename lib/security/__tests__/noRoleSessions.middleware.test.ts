/**
 * A signed-in session with no recognised role is refused on every API route
 * and sent to /unauthorized on pages. There are no staff logins without a role.
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

let currentSession: { user: Record<string, unknown> } | null = null
const getSession = mock.fn(async () => currentSession)

if (typeof mock.module === "function") {
  await mock.module("@/lib/auth0", {
    namedExports: {
      auth0: { middleware: async () => undefined, getSession },
      auth0Raw: { middleware: async () => undefined, getSession },
    },
  })
}

const req = (path: string, method = "GET") => new NextRequest(`http://localhost:3000${path}`, { method })

const NOROLE = { sub: "auth0|n", email: "n@x.test", user_metadata: { role: "admin", client_slug: "acme" } }
const ADMIN = { sub: "auth0|a", email: "a@x.test", "https://assembledview.com/roles": ["admin"] }
const CLIENT = {
  sub: "auth0|c",
  email: "c@x.test",
  "https://assembledview.com/roles": ["client"],
  "https://assembledview.com/client_slugs": ["acme"],
}

test("no-role session: every API route is 403, pages go to /unauthorized", { skip }, async () => {
  const { middleware } = await import("../../../middleware")
  currentSession = { user: NOROLE }
  for (const path of ["/api/pacing/relabels", "/api/dashboard/acme/web-report", "/api/naming/exports/download?path=x", "/api/admin/clients/refresh-slug"]) {
    const res = await middleware(req(path, path.includes("refresh") ? "POST" : "GET"))
    assert.equal(res.status, 403, path)
  }
  const page = await middleware(req("/dashboard/acme"))
  assert.equal(page.status, 307)
  assert.match(page.headers.get("location") ?? "", /\/unauthorized$/)
})

test("admin and client sessions still reach API routes", { skip }, async () => {
  const { middleware } = await import("../../../middleware")
  for (const user of [ADMIN, CLIENT]) {
    currentSession = { user }
    const res = await middleware(req("/api/dashboard/acme/web-report"))
    assert.equal(res.status, 200)
  }
})

test("auth and cron exemptions cover whole segments only", { skip }, async () => {
  const { middleware } = await import("../../../middleware")
  currentSession = null
  for (const path of ["/api/authors", "/api/cronjobs", "/api/auth-extra"]) {
    assert.equal((await middleware(req(path))).status, 401, path)
  }
  currentSession = { user: NOROLE }
  assert.equal((await middleware(req("/api/authors"))).status, 403)
})
