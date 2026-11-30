/**
 * GET /api/codex/search (F8, B37): gate order and query handling.
 * codex_v2 off 404, codex_search off 404, no session 401, not staff 403,
 * short query 400, then the repo with the normalised query and limit.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"
import { setFeatureRowReaderForTests } from "../../features/server.js"
import type { FeatureRow } from "../../features/registry.js"

const skip = mockModuleSkip()

let session: null | { user: { email: string; roles: string[] } } = null
const searchCalls: Array<{ q: string; limit: number }> = []
let searchThrows = false

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => session } },
  })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/codex/searchRepo", {
    namedExports: {
      searchCodex: async (q: string, limit: number) => {
        searchCalls.push({ q, limit })
        if (searchThrows) throw new Error("boom: secret detail")
        const empty = { items: [], more: false }
        return { q, tasks: empty, inbox: empty, meetings: empty }
      },
    },
  })
  await mock.module!("@/lib/codex/scopeSearch", {
    namedExports: {
      searchScopeItems: async () => ({ items: [{ kind: "note", id: 7, scope_kind: "mba", scope_ref: "golf025", title: "Brief", snippet: null, at: null }], more: false }),
    },
  })
}

const allCalls: string[] = []
let filesOutcome: unknown = { connect_url: "/api/codex/m365/connect?feature=search" }
if (supportsMockModule()) {
  const g = (name: string) => async () => {
    allCalls.push(name)
    return { items: [{ id: "1", title: name, snippet: null, href: "/x" }], more: false }
  }
  await mock.module!("@/lib/codex/searchAll", {
    namedExports: {
      searchClients: g("clients"),
      searchPlans: g("plans"),
      searchBillingRecords: g("billing"),
    },
  })
  await mock.module!("@/lib/codex/searchFiles", {
    namedExports: {
      searchFiles: async () => {
        allCalls.push("files")
        return filesOutcome
      },
    },
  })
}

function row(key: string, enabled: boolean): FeatureRow {
  return { key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null }
}

async function call(switches: { codex: boolean; search: boolean; notes?: boolean; all?: boolean }, url: string) {
  setFeatureRowReaderForTests(
    async () =>
      new Map([
        ["codex_v2", row("codex_v2", switches.codex)],
        ["codex_search", row("codex_search", switches.search)],
        ...(switches.notes || switches.all ? (["codex_links", "codex_work_views", "codex_notes"] as const).map((k) => [k, row(k, true)] as const) : []),
        ...(switches.all ? [["codex_search_all", row("codex_search_all", true)] as const] : []),
      ]),
  )
  try {
    const { GET } = await import("../../../app/api/codex/search/route.js")
    return await GET(new Request(url))
  } finally {
    setFeatureRowReaderForTests(null)
  }
}

const URL_OK = "http://l/api/codex/search?q=%20brand%20%20report%20&limit=50"

test("codex_v2 off: 404 before auth, repo not called", { skip }, async () => {
  searchCalls.length = 0
  session = null
  const res = await call({ codex: false, search: true }, URL_OK)
  assert.equal(res.status, 404)
  assert.deepEqual(await res.json(), { error: "not_found" })
  assert.equal(searchCalls.length, 0)
})

test("codex_search off: 404 before auth, repo not called", { skip }, async () => {
  searchCalls.length = 0
  session = { user: { email: "luke@x.au", roles: ["admin"] } }
  const res = await call({ codex: true, search: false }, URL_OK)
  assert.equal(res.status, 404)
  assert.equal(searchCalls.length, 0)
})

test("codex_search off comes before auth: 404 with no session and with a client role", { skip }, async () => {
  searchCalls.length = 0
  for (const who of [null, { user: { email: "c@client.com", roles: ["client"] } }]) {
    session = who
    const res = await call({ codex: true, search: false }, URL_OK)
    assert.equal(res.status, 404, `session ${JSON.stringify(who)}`)
    assert.deepEqual(await res.json(), { error: "not_found" })
  }
  assert.equal(searchCalls.length, 0)
})

test("no session: 401", { skip }, async () => {
  session = null
  const res = await call({ codex: true, search: true }, URL_OK)
  assert.equal(res.status, 401)
})

test("client role: 403, repo not called", { skip }, async () => {
  searchCalls.length = 0
  session = { user: { email: "c@client.com", roles: ["client"] } }
  const res = await call({ codex: true, search: true }, URL_OK)
  assert.equal(res.status, 403)
  assert.equal(searchCalls.length, 0)
})

test("staff, query under 2 characters: 400, repo not called", { skip }, async () => {
  searchCalls.length = 0
  session = { user: { email: "luke@x.au", roles: ["admin"] } }
  const res = await call({ codex: true, search: true }, "http://l/api/codex/search?q=%20a%20")
  assert.equal(res.status, 400)
  assert.equal(((await res.json()) as { error: string }).error, "query_too_short")
  assert.equal(searchCalls.length, 0)
})

test("staff: 200 with the normalised query and the clamped limit", { skip }, async () => {
  searchCalls.length = 0
  session = { user: { email: "luke@x.au", roles: ["admin"] } }
  const res = await call({ codex: true, search: true }, URL_OK)
  assert.equal(res.status, 200)
  assert.deepEqual(searchCalls, [{ q: "brand report", limit: 25 }])
  const body = (await res.json()) as { q: string }
  assert.equal(body.q, "brand report")
})

test("a repo failure is a 500 without the error detail", { skip }, async () => {
  session = { user: { email: "luke@x.au", roles: ["admin"] } }
  searchThrows = true
  const errors = mock.method(console, "error", () => {})
  try {
    const res = await call({ codex: true, search: true }, URL_OK)
    assert.equal(res.status, 500)
    const text = await res.text()
    assert.doesNotMatch(text, /secret detail/)
  } finally {
    searchThrows = false
    errors.mock.restore()
  }
})

test("codex_notes on: notes, decisions and threads come back as their own group; off: no group", { skip }, async () => {
  session = { user: { email: "staff@assembledmedia.com.au", roles: ["admin"] } }
  const on = (await (await call({ codex: true, search: true, notes: true }, URL_OK)).json()) as { notes?: { items: Array<{ id: number }> } }
  assert.equal(on.notes?.items[0]?.id, 7)
  const off = (await (await call({ codex: true, search: true }, URL_OK)).json()) as { notes?: unknown }
  assert.equal(off.notes, undefined)
  session = null
})

type AllBody = { clients?: unknown; plans?: unknown; billing?: unknown; files?: unknown; files_connect_url?: string }

test("codex_search_all on: clients, plans, billing and files; a Connect link when Microsoft 365 isn't usable; off: none", { skip }, async () => {
  // Codex is admin only today (CODEX_SHADOW_ROLES), so billing, admin only like the billing pages, shows to every Codex user.
  allCalls.length = 0
  session = { user: { email: "luke@assembledmedia.com.au", roles: ["admin"] } }
  const first = (await (await call({ codex: true, search: true, all: true }, URL_OK)).json()) as AllBody
  assert.ok(first.clients && first.plans && first.billing)
  assert.equal(first.files, undefined)
  assert.equal(first.files_connect_url, "/api/codex/m365/connect?feature=search")

  filesOutcome = { group: { items: [{ id: "u", title: "Brief.docx", snippet: null, href: "https://x.sharepoint.com/a", external: true }], more: false } }
  const connected = (await (await call({ codex: true, search: true, all: true }, URL_OK)).json()) as AllBody
  assert.ok(connected.files)
  assert.equal(connected.files_connect_url, undefined)

  allCalls.length = 0
  filesOutcome = null
  const off = (await (await call({ codex: true, search: true, notes: true }, URL_OK)).json()) as AllBody
  assert.equal(off.clients, undefined)
  assert.equal(allCalls.length, 0, "switch off: no phase 4 query")
  session = null
})
