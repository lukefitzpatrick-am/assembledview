/**
 * Clients never write billing (Luke, 29 Nov 2026). Every billing write route
 * refuses a client session, and a session with no role, before any write.
 */
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  writes: [] as string[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => (m.user ? { user: m.user } : null)) },
}))
vi.mock("@/lib/auth/getCurrentUser", () => ({
  getCurrentUser: vi.fn(async () => m.user),
}))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({
  checkClientMbaAccess: vi.fn(async () => ({ ok: true, isClient: true })),
}))
vi.mock("@/lib/data/writeBillingOverrides", () => ({
  replaceBillingOverrideLine: vi.fn(async () => {
    m.writes.push("replace_line")
    return {}
  }),
  resetBillingOverrideLine: vi.fn(async () => {
    m.writes.push("reset_line")
    return {}
  }),
  assertVersionOwnedByMba: vi.fn(async () => {
    m.writes.push("anomaly")
  }),
  BillingOverrideWriteError: class extends Error {},
}))
vi.mock("@/lib/data/writeApprovals", () => ({
  writeMbaLineApprovals: vi.fn(async () => {
    m.writes.push("approvals")
    return {}
  }),
}))
vi.mock("@/lib/data/readApprovals", () => ({ readMbaLineApprovals: vi.fn(async () => []) }))
vi.mock("@/db", () => ({
  getDb: () => ({
    execute: vi.fn(async () => {
      m.writes.push("db")
      return []
    }),
  }),
}))

import { POST as replaceLine } from "../replace_line/route"
import { POST as resetLine } from "../reset_line/route"
import { POST as refetchAnomaly } from "../refetch-anomaly/route"
import { POST as dedupeAnomaly } from "../working-dedupe-anomaly/route"
import { PATCH as approvals } from "../../mba-line-approvals/route"

const NS = "https://assembledview.com"
const CLIENT = { sub: "auth0|c", email: "c@acme.test", [`${NS}/roles`]: ["client"], [`${NS}/client_slugs`]: ["acme"] }
const NOROLE = { sub: "auth0|n", email: "n@x.test" }

const body = {
  media_plan_version_id: 1,
  media_plan_version: 1,
  versionId: 1,
  mba_number: "acme001",
  mba: "acme001",
  line_item_id: "acme001-search-1",
  component: "media",
  months: [{ month: "2026-11", amount: 100 }],
  date_basis: "start",
  lines: [],
}

function req(path: string, method: string) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  })
}

const routes: [string, () => Promise<Response>][] = [
  ["replace_line", () => replaceLine(req("/api/billing-overrides/replace_line", "POST"))],
  ["reset_line", () => resetLine(req("/api/billing-overrides/reset_line", "POST"))],
  ["refetch-anomaly", () => refetchAnomaly(req("/api/billing-overrides/refetch-anomaly", "POST"))],
  ["working-dedupe-anomaly", () => dedupeAnomaly(req("/api/billing-overrides/working-dedupe-anomaly", "POST"))],
  ["mba-line-approvals PATCH", () => approvals(req("/api/mba-line-approvals", "PATCH"))],
]

describe("clients never write billing", () => {
  beforeEach(() => {
    m.writes = []
  })

  for (const [name, call] of routes) {
    it(`${name} refuses a client and a session with no role`, async () => {
      for (const user of [CLIENT, NOROLE]) {
        m.user = user
        expect((await call()).status).toBe(403)
      }
      expect(m.writes).toEqual([])
    })
  }
})
