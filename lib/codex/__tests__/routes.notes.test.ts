/**
 * Phase 3 note routes: codex_v2 and codex_notes 404 before auth, session 401,
 * non-staff 403; the author is the session (never the body); templates,
 * bad input, a stale save's 409 with who saved, delete passes admin; 500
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
const summary = { id: 5, title: "Brief" }

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", { namedExports: { auth0: { getSession: async () => session } } })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/codex/rosterRead", { namedExports: { loadRosterPeople: async () => [] } })
  const rec = (name: string, result: (...a: unknown[]) => unknown) => async (...args: unknown[]) => {
    calls.push([name, args])
    if (mode === "boom") throw new Error("secret detail")
    return result(...args)
  }
  await mock.module!("@/lib/codex/notesRepo", {
    namedExports: {
      listNotes: rec("listNotes", () => [summary]),
      createNote: rec("createNote", () => ({ ok: true, note: summary, unresolved: [] })),
      getNote: rec("getNote", () => ({ ok: true, note: summary })),
      saveNote: rec("saveNote", () =>
        mode === "stale" ? { ok: false, reason: "stale", message: "Reload to see Olive Owner's changes.", holder_name: "Olive Owner" } : { ok: true, note: summary, version: 2, mbas: [], unresolved: [] },
      ),
      deleteNote: rec("deleteNote", () => ({ ok: true })),
      lockNote: rec("lockNote", () => ({ ok: true, editing_email: "a@x.au", lock_until: "t" })),
      listNoteComments: rec("listNoteComments", () => ({ ok: true, items: [] })),
      createNoteComment: rec("createNoteComment", () => ({ ok: true, comment: { id: 1 }, unresolved: [] })),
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
const list = async () => import("../../../app/api/codex/notes/route.js")
const one = async () => import("../../../app/api/codex/notes/[id]/route.js")

test("gates, author from the session, templates, stale save, delete and 500", { skip }, async () => {
  session = null
  for (const off of ["codex_v2", "codex_notes"]) {
    await withSwitches({ ...ON, [off]: false }, async () => {
      assert.equal((await (await list()).GET(req("/api/codex/notes?kind=mba&ref=golf025"))).status, 404, off)
    })
  }
  await withSwitches(ON, async () => {
    const { GET, POST } = await list()
    assert.equal((await GET(req("/api/codex/notes?kind=mba&ref=golf025"))).status, 401)
    session = { user: { email: "x@x.au", roles: ["client"] } }
    assert.equal((await GET(req("/api/codex/notes?kind=mba&ref=golf025"))).status, 403)
    assert.equal(calls.length, 0)
    session = { user: { email: "Olive@X.au", name: "Olive", roles: ["admin"] } }
    assert.equal((await GET(req("/api/codex/notes?kind=task&ref=1"))).status, 400)
    assert.equal((await GET(req("/api/codex/notes?kind=mba&ref=GOLF025"))).status, 200)
    assert.deepEqual(calls.at(-1)![1][0], { kind: "mba", ref: "golf025" })
    assert.equal((await POST(req("/api/codex/notes?kind=mba&ref=golf025", "POST", { template: "nope" }))).status, 400)
    const made = await POST(req("/api/codex/notes?kind=mba&ref=golf025", "POST", { template: "brief", owner_email: "evil@x.au" }))
    assert.equal(made.status, 201)
    const input = calls.at(-1)![1][1] as { title: string; body: string; actor: string }
    assert.equal(input.title, "Campaign brief")
    assert.match(input.body, /## Objective/)
    assert.equal(input.actor, "olive@x.au")

    const { PUT, DELETE } = await one()
    assert.equal((await PUT(req("/api/codex/notes/5", "PUT", { title: "x", body: "y" }), ctx("5"))).status, 400, "no base_version")
    assert.equal((await PUT(req("/api/codex/notes/abc", "PUT", { title: "x", body: "y", base_version: 1 }), ctx("abc"))).status, 400)
    mode = "stale"
    const stale = await PUT(req("/api/codex/notes/5", "PUT", { title: "x", body: "y", base_version: 1 }), ctx("5"))
    assert.equal(stale.status, 409)
    assert.equal(((await stale.json()) as { holder_name: string }).holder_name, "Olive Owner")
    mode = "ok"
    assert.equal((await DELETE(req("/api/codex/notes/5", "DELETE"), ctx("5"))).status, 200)
    assert.deepEqual(calls.at(-1), ["deleteNote", [5, "olive@x.au", true]])

    const lock = (await import("../../../app/api/codex/notes/[id]/lock/route.js")).POST
    assert.equal((await lock(req("/api/codex/notes/5/lock", "POST", { action: "steal" }), ctx("5"))).status, 400)
    assert.equal((await lock(req("/api/codex/notes/5/lock", "POST", { action: "take" }), ctx("5"))).status, 200)
    const comments = (await import("../../../app/api/codex/notes/[id]/comments/route.js")).POST
    assert.equal((await comments(req("/api/codex/notes/5/comments", "POST", { body: "  " }), ctx("5"))).status, 400)
    assert.equal((await comments(req("/api/codex/notes/5/comments", "POST", { body: "hi", author_name: "Evil" }), ctx("5"))).status, 201)
    assert.equal((calls.at(-1)![1][1] as { authorName: string }).authorName, "Olive")

    mode = "boom"
    const boom = await GET(req("/api/codex/notes?kind=mba&ref=golf025"))
    assert.equal(boom.status, 500)
    assert.ok(!JSON.stringify(await boom.json()).includes("secret"))
    mode = "ok"
  })
})
