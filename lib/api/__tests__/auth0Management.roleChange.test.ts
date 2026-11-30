/** L6: changing a user's role removes the other app role, so a demoted admin loses admin. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const ENV = {
  AUTH0_DOMAIN: "tenant.example",
  AUTH0_MGMT_CLIENT_ID: "id",
  AUTH0_MGMT_CLIENT_SECRET: "secret",
  AUTH0_MGMT_AUDIENCE: "https://tenant.example/api/v2/",
  AUTH0_ROLE_ADMIN_ID: "rol_admin",
  AUTH0_ROLE_CLIENT_ID: "rol_client",
  AUTH0_DB_CONNECTION: "db",
  APP_BASE_URL: "http://localhost",
}

describe("removeOtherAppRole", () => {
  const calls: Array<{ url: string; method: string; body: unknown }> = []
  beforeEach(() => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v)
    calls.length = 0
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null })
      if (url.endsWith("/oauth/token")) {
        return new Response(JSON.stringify({ access_token: "t", token_type: "Bearer", expires_in: 3600 }))
      }
      return new Response(null, { status: 204 })
    })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("demoting to client removes the admin role", async () => {
    const { removeOtherAppRole } = await import("@/lib/api/auth0Management")
    await removeOtherAppRole("auth0|u1", "client")
    const api = calls.filter((c) => !c.url.endsWith("/oauth/token"))
    expect(api[0]).toMatchObject({ method: "DELETE", body: { roles: ["rol_admin"] } })
    expect(api[0]!.url).toContain("/api/v2/users/auth0%7Cu1/roles")
  })

  it("promoting to admin removes the client role", async () => {
    const { removeOtherAppRole } = await import("@/lib/api/auth0Management")
    await removeOtherAppRole("auth0|u2", "admin")
    const api = calls.filter((c) => !c.url.endsWith("/oauth/token"))
    expect(api[0]).toMatchObject({ method: "DELETE", body: { roles: ["rol_client"] } })
  })
})
