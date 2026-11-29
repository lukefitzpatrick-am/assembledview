/**
 * Route gates for the Codex phase 1 write and read endpoints: task links,
 * backlinks, triage and the bulk route's mba_number. Each must answer 404
 * with its switch off (a hidden feature never confirms it exists), 401
 * without a session, 403 for a client role, 404 for a task in a private
 * project the viewer can't see (before the store is called), take the
 * author from the session and never from the body, and map the store's
 * refusals (the 50-link limit, a missing target, a self link) to their
 * statuses. The stores are mocked; their own rules are in links.test.ts,
 * triage.test.ts and the database tests.
 *
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

type Session = { user: { email?: string; roles?: string[] } } | null
const state: { session: Session; on: Set<string>; hidden: Set<number> } = {
  session: null,
  on: new Set(),
  hidden: new Set(),
}

const calls: Record<string, unknown[][]> = {}
function record(name: string, args: unknown[]) {
  ;(calls[name] ??= []).push(args)
}
function reset() {
  for (const k of Object.keys(calls)) delete calls[k]
  state.session = { user: { email: "Staff@Assembled.example", roles: ["admin"] } }
  state.on = new Set(["codex_v2", "codex_links", "codex_triage"])
  state.hidden = new Set()
  addResult.value = { ok: true, link: { id: 1 }, created: true }
  mbaCheck.value = { ok: true, mbaNumber: "GOLF025" }
}

const addResult: { value: unknown } = { value: null }
const m365: { prepared: unknown; link: unknown } = { prepared: null, link: null }
const mbaCheck: { value: unknown } = { value: null }

class FakeBulkError extends Error {
  constructor(
    readonly taskId: number,
    readonly statusCode: 400 | 409,
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/lib/auth0", { namedExports: { auth0: { getSession: async () => state.session } } })
  await mock.module!("@/lib/rbac", { namedExports: { getUserRoles: (u: { roles?: string[] }) => u.roles ?? [] } })
  await mock.module!("@/lib/features/server", {
    namedExports: { isFeatureOn: async (key: string) => state.on.has(key) },
  })
  await mock.module!("@/db", { namedExports: { db: {} } })
  await mock.module!("@/lib/codex/taskVisibility", {
    namedExports: {
      isTaskHiddenFrom: async (_db: unknown, id: number) => state.hidden.has(id),
      hiddenTaskIds: async (_db: unknown, ids: number[]) => new Set(ids.filter((id) => state.hidden.has(id))),
    },
  })
  await mock.module!("@/lib/codex/linksRepo", {
    namedExports: {
      listTaskLinks: async (...args: unknown[]) => (record("listTaskLinks", args), []),
      addTaskLink: async (...args: unknown[]) => (record("addTaskLink", args), addResult.value),
      removeTaskLink: async (...args: unknown[]) => (record("removeTaskLink", args), { ok: true }),
      listTasksLinkedTo: async (...args: unknown[]) => (record("listTasksLinkedTo", args), [{ id: 3 }]),
      isHiddenTaskTarget: async (kind: string, ref: string) => kind === "task" && state.hidden.has(Number(ref)),
      getTaskLink: async (...args: unknown[]) => (record("getTaskLink", args), m365.link),
    },
  })
  await mock.module!("@/lib/codex/m365Links", {
    namedExports: {
      prepareM365Link: async (...args: unknown[]) => (record("prepareM365Link", args), m365.prepared),
      isOwnerOnly: (l: { to_kind: string; to_ref: string }) => l.to_kind === "m365_mail" || l.to_ref.startsWith("me:"),
      m365OpenUrl: async (...args: unknown[]) => (record("m365OpenUrl", args), { ok: true, url: "https://outlook.example/x" }),
    },
  })
  await mock.module!("@/lib/codex/triageRepo", {
    namedExports: {
      readTriage: async (...args: unknown[]) => (record("readTriage", args), { groups: [], total: 0, truncated: false }),
      checkBulkMba: async (...args: unknown[]) => (record("checkBulkMba", args), mbaCheck.value),
    },
  })
  await mock.module!("@/lib/auth/getCurrentUser", { namedExports: { getCurrentUser: async () => null } })
  await mock.module!("@/lib/codex/assigneeWrite", {
    namedExports: { resolveAssigneeForWrite: async (email: string) => ({ ok: true, email, resolved: false }) },
  })
  await mock.module!("@/lib/codex/repo", {
    namedExports: {
      CodexBulkError: FakeBulkError,
      bulkUpdateTasks: async (...args: unknown[]) => (record("bulkUpdateTasks", args), []),
      bulkSoftDeleteTasks: async (...args: unknown[]) => (record("bulkSoftDeleteTasks", args), []),
    },
  })
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const linkCtx = (id: string, linkId: string) => ({ params: Promise.resolve({ id, linkId }) })
const post = (url: string, body: unknown) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

async function routes() {
  const links = await import("../../../app/api/codex/tasks/[id]/links/route.js")
  const linkById = await import("../../../app/api/codex/tasks/[id]/links/[linkId]/route.js")
  const backlinks = await import("../../../app/api/codex/links/route.js")
  const triage = await import("../../../app/api/codex/triage/route.js")
  const bulk = await import("../../../app/api/codex/tasks/bulk/route.js")
  return { links, linkById, backlinks, triage, bulk }
}

async function gated() {
  const { links, linkById, backlinks, triage } = await routes()
  return [
    { label: "GET links", sw: "codex_links", run: () => links.GET(new Request("http://x/api/codex/tasks/7/links"), ctx("7")) },
    { label: "POST links", sw: "codex_links", run: () => links.POST(post("http://x/api/codex/tasks/7/links", { kind: "mba", ref: "golf025" }), ctx("7")) },
    { label: "DELETE link", sw: "codex_links", run: () => linkById.DELETE(new Request("http://x/api/codex/tasks/7/links/2", { method: "DELETE" }), linkCtx("7", "2")) },
    { label: "GET backlinks", sw: "codex_links", run: () => backlinks.GET(new Request("http://x/api/codex/links?kind=mba&ref=golf025")) },
    { label: "GET triage", sw: "codex_triage", run: () => triage.GET(new Request("http://x/api/codex/triage")) },
  ]
}

test("each route: 404 with Codex or its own switch off, 401 without a session, 403 for a client role", { skip }, async () => {
  for (const r of await gated()) {
    reset()
    state.on.delete("codex_v2")
    assert.equal((await r.run()).status, 404, `${r.label}: codex_v2 off`)
    reset()
    state.on.delete(r.sw)
    assert.equal((await r.run()).status, 404, `${r.label}: ${r.sw} off`)
    reset()
    state.session = null
    assert.equal((await r.run()).status, 401, `${r.label}: no session`)
    reset()
    state.session = { user: { email: "client@brand.example", roles: ["client"] } }
    assert.equal((await r.run()).status, 403, `${r.label}: client role`)
    assert.equal(Object.keys(calls).length, 0, `${r.label}: no store call when refused`)
  }
})

test("a task in a private project the viewer can't see is 404 and the store is never called", { skip }, async () => {
  const { links, linkById, backlinks } = await routes()
  reset()
  state.hidden.add(7)
  assert.equal((await links.GET(new Request("http://x/api/codex/tasks/7/links"), ctx("7"))).status, 404)
  assert.equal((await links.POST(post("http://x/api/codex/tasks/7/links", { kind: "url", ref: "https://a.example" }), ctx("7"))).status, 404)
  assert.equal((await linkById.DELETE(new Request("http://x", { method: "DELETE" }), linkCtx("7", "2"))).status, 404)
  assert.equal(calls.listTaskLinks, undefined)
  assert.equal(calls.addTaskLink, undefined)
  assert.equal(calls.removeTaskLink, undefined)
  // Backlinks of a hidden task: an empty list, no hint it exists, store not read.
  const res = await backlinks.GET(new Request("http://x/api/codex/links?kind=task&ref=7"))
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { items: [] })
  assert.equal(calls.listTasksLinkedTo, undefined)
})

test("POST links takes the author from the session, never the body", { skip }, async () => {
  const { links } = await routes()
  reset()
  const res = await links.POST(
    post("http://x/api/codex/tasks/7/links", {
      kind: "mba",
      ref: "golf025",
      label: "Signed IO",
      created_by_email: "someone.else@example.com",
      actor_email: "someone.else@example.com",
    }),
    ctx("7"),
  )
  assert.equal(res.status, 201)
  const [taskId, input, actor] = calls.addTaskLink[0]
  assert.equal(taskId, 7)
  assert.deepEqual(input, { kind: "mba", ref: "golf025", label: "Signed IO" })
  assert.equal(actor, "staff@assembled.example")
})

test("POST links maps the store's refusals: limit 409, missing target 404, self link 400, duplicate 200", { skip }, async () => {
  const { links } = await routes()
  const send = () => links.POST(post("http://x/api/codex/tasks/7/links", { kind: "task", ref: "9" }), ctx("7"))
  const cases: Array<[unknown, number, string | null]> = [
    [{ ok: false, reason: "limit" }, 409, "links_limit"],
    [{ ok: false, reason: "target_not_found" }, 404, "target_not_found"],
    [{ ok: false, reason: "self_link" }, 400, "self_link"],
    [{ ok: false, reason: "task_not_found" }, 404, "not_found"],
    [{ ok: true, link: { id: 4 }, created: false }, 200, null],
  ]
  for (const [result, status, error] of cases) {
    reset()
    addResult.value = result
    const res = await send()
    assert.equal(res.status, status, JSON.stringify(result))
    if (error) assert.equal(((await res.json()) as { error: string }).error, error)
  }
  reset()
  const bad = await links.POST(post("http://x/api/codex/tasks/7/links", { kind: "m365_mail", ref: "x" }), ctx("7"))
  assert.equal(bad.status, 400)
  assert.equal(calls.addTaskLink, undefined)
})

test("triage reads as the session's email", { skip }, async () => {
  const { triage } = await routes()
  reset()
  assert.equal((await triage.GET(new Request("http://x/api/codex/triage"))).status, 200)
  assert.equal(calls.readTriage[0][0], "staff@assembled.example")
})

test("bulk mba_number: refused with codex_triage off, 409 for another client, stored as the plan spells it", { skip }, async () => {
  const { bulk } = await routes()
  const send = () => bulk.POST(post("http://x/api/codex/tasks/bulk", { ids: [7, 8], patch: { mba_number: "golf025" } }))

  reset()
  state.on.delete("codex_triage")
  assert.equal((await send()).status, 400)
  assert.equal(calls.checkBulkMba, undefined)
  assert.equal(calls.bulkUpdateTasks, undefined)

  reset()
  mbaCheck.value = { ok: false, id: 8, message: "Task 8 is for another client than GOLF025." }
  const refused = await send()
  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as { id: number }).id, 8)
  assert.equal(calls.bulkUpdateTasks, undefined)

  reset()
  assert.equal((await send()).status, 200)
  const [ids, patch, actor] = calls.bulkUpdateTasks[0] as [number[], { mbaNumber: string }, string]
  assert.deepEqual(ids, [7, 8])
  assert.equal(patch.mbaNumber, "GOLF025")
  assert.equal(actor, "staff@assembled.example")

  reset()
  state.hidden.add(8)
  assert.equal((await send()).status, 409, "a hidden task refuses the whole batch before the MBA check")
  assert.equal(calls.checkBulkMba, undefined)

  reset()
  const badShape = await bulk.POST(post("http://x/api/codex/tasks/bulk", { ids: [7], patch: { mba_number: "<x>" } }))
  assert.equal(badShape.status, 400)
})

test("m365 links: refused while codex_m365 is off; with it on, checked against Microsoft with this request before the store", { skip }, async () => {
  const { links } = await routes()
  reset()
  state.on.add("codex_m365")
  m365.prepared = { ok: true, kind: "m365_mail", ref: "AAMkID", label: "Signed IO · Ana" }
  const body = { kind: "m365_mail", ref: "AAMkID", owner_email: "someone@else.example" }
  const req = post("http://x/api/codex/tasks/7/links", body)
  const res = await links.POST(req, ctx("7"))
  assert.equal(res.status, 201)
  assert.equal(calls.prepareM365Link[0][0], req, "the owner's token comes from this request's session")
  assert.deepEqual(calls.prepareM365Link[0].slice(1), ["m365_mail", "AAMkID", null])
  assert.deepEqual(calls.addTaskLink[0], [7, { kind: "m365_mail", ref: "AAMkID", label: "Signed IO · Ana" }, "staff@assembled.example"])

  reset()
  state.on.add("codex_m365")
  m365.prepared = { ok: false, status: 409, error: "consent_needed", message: "Allow", connect_url: "/api/codex/m365/connect?feature=mail" }
  const refused = await links.POST(post("http://x/api/codex/tasks/7/links", body), ctx("7"))
  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as { connect_url: string }).connect_url, "/api/codex/m365/connect?feature=mail")
  assert.equal(calls.addTaskLink, undefined)
})

test("open a Microsoft 365 link: 404 with either switch off, hidden task 404, someone else's email 403, own email gives its URL", { skip }, async () => {
  const open = await import("../../../app/api/codex/tasks/[id]/links/[linkId]/open/route.js")
  const run = () => open.GET(new Request("http://x/api/codex/tasks/7/links/2/open"), linkCtx("7", "2"))
  const mail = { id: 2, to_kind: "m365_mail", to_ref: "AAMk", owner_email: "luke@assembled.example" }
  for (const off of ["codex_links", "codex_m365"]) {
    reset()
    state.on.add("codex_m365")
    state.on.delete(off)
    assert.equal((await run()).status, 404)
  }
  reset()
  state.on.add("codex_m365")
  state.hidden.add(7)
  assert.equal((await run()).status, 404)
  assert.equal(calls.getTaskLink, undefined)

  reset()
  state.on.add("codex_m365")
  m365.link = mail
  const other = await run()
  assert.equal(other.status, 403)
  assert.equal(calls.m365OpenUrl, undefined)

  reset()
  state.on.add("codex_m365")
  m365.link = { ...mail, owner_email: "staff@assembled.example" }
  const own = await run()
  assert.deepEqual(await own.json(), { url: "https://outlook.example/x" })
})
