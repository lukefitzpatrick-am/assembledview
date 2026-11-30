/**
 * Phase 3 decision and thread routes: codex_notes 404 before auth, session
 * 401, non-staff 403; the author is the session (never the body); a decision
 * has no PATCH or DELETE; bad input 400; refusals map to their status; 500
 * without detail.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"
import { setFeatureRowReaderForTests } from "../../features/server.js"
import type { FeatureRow } from "../../features/registry.js"

const skip = mockModuleSkip()

let session: null | { user: { email?: string; name?: string; roles: string[] } } = null
const calls: Array<[string, unknown[]]> = []
let mode = "ok"

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", { namedExports: { auth0: { getSession: async () => session } } })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/codex/rosterRead", { namedExports: { loadRosterPeople: async () => [] } })
  const rec = (name: string, result: (...a: unknown[]) => unknown) => async (...args: unknown[]) => {
    calls.push([name, args])
    if (mode === "boom") throw new Error("secret detail")
    return result(...args)
  }
  await mock.module!("@/lib/codex/decisionsRepo", {
    namedExports: {
      listDecisions: rec("listDecisions", () => []),
      createDecision: rec("createDecision", () =>
        mode === "superseded" ? { ok: false, reason: "already_superseded", message: "Supersede the newer one." } : { ok: true, decision: { id: 9 } },
      ),
    },
  })
  await mock.module!("@/lib/codex/threadsRepo", {
    namedExports: {
      readThread: rec("readThread", () => ({ messages: [], following: false, followers: 0, has_more: false })),
      postMessage: rec("postMessage", () => ({ ok: true, message: { id: 3 }, unresolved: [] })),
      editMessage: rec("editMessage", () =>
        mode === "forbidden" ? { ok: false, reason: "forbidden", message: "Only the author." } : { ok: true, message: { id: 3 }, unresolved: [] },
      ),
      deleteMessage: rec("deleteMessage", () => ({ ok: true })),
      setThreadFollow: rec("setThreadFollow", (_s: unknown, _a: unknown, on: unknown) => ({ ok: true, following: on })),
    },
  })
}

function row(key: string, enabled: boolean): FeatureRow {
  return { key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null }
}
async function withSwitches<T>(on: Record<string, boolean>, run: () => Promise<T>): Promise<T> {
  setFeatureRowReaderForTests(async () => new Map(Object.entries(on).map(([k, v]) => [k, row(k, v)])))
  try {
    return await run()
  } finally {
    setFeatureRowReaderForTests(null)
  }
}
const ON = { codex_v2: true, codex_links: true, codex_work_views: true, codex_notes: true }
const req = (url: string, method = "GET", body?: unknown) =>
  new Request(`http://l${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

test("decisions: gates, author from the session, no edit path, refusals and 500", { skip }, async () => {
  session = null
  calls.length = 0
  const routes = await import("../../../app/api/codex/decisions/route.js")
  assert.deepEqual(Object.keys(routes).filter((k) => /^[A-Z]+$/.test(k)).sort(), ["GET", "POST"])
  await withSwitches({ ...ON, codex_notes: false }, async () => {
    assert.equal((await routes.GET(req("/api/codex/decisions?kind=client&ref=4"))).status, 404)
  })
  await withSwitches(ON, async () => {
    assert.equal((await routes.GET(req("/api/codex/decisions?kind=client&ref=4"))).status, 401)
    session = { user: { email: "x@x.au", roles: ["client"] } }
    assert.equal((await routes.POST(req("/api/codex/decisions?kind=client&ref=4", "POST", { question: "q", choice: "c" }))).status, 403)
    assert.equal(calls.length, 0)
    session = { user: { email: "Olive@X.au", name: "Olive", roles: ["admin"] } }
    assert.equal((await routes.GET(req("/api/codex/decisions?kind=note&ref=4"))).status, 400)
    assert.equal((await routes.POST(req("/api/codex/decisions?kind=client&ref=4", "POST", { question: "q" }))).status, 400)
    const made = await routes.POST(req("/api/codex/decisions?kind=client&ref=4", "POST", { question: "q", choice: "c", created_by_email: "evil@x.au" }))
    assert.equal(made.status, 201)
    const [, args] = calls.at(-1)!
    assert.deepEqual(args[0], { kind: "client", ref: "4" })
    assert.equal((args[1] as { decided_by_email: string }).decided_by_email, "olive@x.au")
    assert.equal(String(args[2]).toLowerCase(), "olive@x.au")
    mode = "superseded"
    assert.equal((await routes.POST(req("/api/codex/decisions?kind=client&ref=4", "POST", { question: "q", choice: "c", supersedes_id: 2 }))).status, 409)
    mode = "boom"
    const boom = await routes.GET(req("/api/codex/decisions?kind=client&ref=4"))
    assert.equal(boom.status, 500)
    assert.ok(!JSON.stringify(await boom.json()).includes("secret"))
    mode = "ok"
  })
})

test("threads: gates, author from the session, paging, edit refusals, follow", { skip }, async () => {
  session = null
  calls.length = 0
  const thread = await import("../../../app/api/codex/threads/route.js")
  const message = await import("../../../app/api/codex/threads/messages/[id]/route.js")
  const follow = await import("../../../app/api/codex/threads/follow/route.js")
  await withSwitches({ ...ON, codex_v2: false }, async () => {
    assert.equal((await thread.GET(req("/api/codex/threads?kind=mba&ref=golf025"))).status, 404)
  })
  await withSwitches(ON, async () => {
    assert.equal((await thread.POST(req("/api/codex/threads?kind=mba&ref=golf025", "POST", { body: "hi" }))).status, 401)
    session = { user: { email: "x@x.au", roles: ["client"] } }
    assert.equal((await thread.GET(req("/api/codex/threads?kind=mba&ref=golf025"))).status, 403)
    assert.equal(calls.length, 0)
    session = { user: { email: "Olive@X.au", name: "Olive", roles: ["admin"] } }
    assert.equal((await thread.GET(req("/api/codex/threads?kind=mba&ref=golf025&before=x"))).status, 400)
    assert.equal((await thread.GET(req("/api/codex/threads?kind=mba&ref=GOLF025&before=40"))).status, 200)
    assert.deepEqual(calls.at(-1), ["readThread", [{ kind: "mba", ref: "golf025" }, "olive@x.au", { beforeId: 40 }]])
    assert.equal((await thread.POST(req("/api/codex/threads?kind=mba&ref=golf025", "POST", { body: "   " }))).status, 400)
    const posted = await thread.POST(req("/api/codex/threads?kind=mba&ref=golf025", "POST", { body: "hi", author_email: "evil@x.au", author_name: "Evil" }))
    assert.equal(posted.status, 201)
    const input = calls.at(-1)![1][1] as { actor: string; authorName: string }
    assert.equal(input.actor.toLowerCase(), "olive@x.au")
    assert.equal(input.authorName, "Olive")

    assert.equal((await message.PATCH(req("/api/codex/threads/messages/abc", "PATCH", { body: "x" }), ctx("abc"))).status, 400)
    mode = "forbidden"
    assert.equal((await message.PATCH(req("/api/codex/threads/messages/3", "PATCH", { body: "x" }), ctx("3"))).status, 403)
    mode = "ok"
    assert.equal((await message.DELETE(req("/api/codex/threads/messages/3", "DELETE"), ctx("3"))).status, 200)

    assert.equal((await follow.POST(req("/api/codex/threads/follow?kind=mba&ref=golf025", "POST", { follow: "yes" }))).status, 400)
    const off = await follow.POST(req("/api/codex/threads/follow?kind=mba&ref=golf025", "POST", { follow: false }))
    assert.deepEqual(await off.json(), { following: false })

    mode = "boom"
    const boom = await thread.GET(req("/api/codex/threads?kind=mba&ref=golf025"))
    assert.equal(boom.status, 500)
    assert.ok(!JSON.stringify(await boom.json()).includes("secret"))
    mode = "ok"
  })
})
