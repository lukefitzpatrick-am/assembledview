/**
 * linksRepo rules against a stub database (no Postgres): the 50-link limit,
 * an identical link returned instead of duplicated, a racing duplicate
 * answered with the existing row, the author normalised from the actor, the
 * activity row in the same transaction, a hidden or missing task refused,
 * and task targets the viewer can't see left out on read.
 *
 * The stub answers each awaited query with the next queued result, in the
 * order the store runs them. Requires `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

const queue: unknown[] = []
const inserted: unknown[] = []
const activity: unknown[] = []
const live = new Set<number>()
const hidden = new Set<number>()

/** A drizzle-like builder: every method chains; awaiting it takes the next queued result. */
function chain(): unknown {
  const target = () => undefined
  return new Proxy(target, {
    get(_t, prop) {
      if (prop === "then") {
        const value = queue.shift()
        return (resolve: (v: unknown) => void) => resolve(value)
      }
      if (prop === "values") {
        return (v: unknown) => {
          inserted.push(v)
          return chain()
        }
      }
      return () => chain()
    },
  })
}

const stubDb = {
  select: () => chain(),
  insert: () => chain(),
  delete: () => chain(),
  transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(stubDb),
}

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/db", {
    namedExports: {
      db: stubDb,
      schema: new Proxy({}, { get: () => new Proxy({}, { get: (_t, p) => String(p) }) }),
    },
  })
  await mock.module!("drizzle-orm", {
    namedExports: {
      and: (...a: unknown[]) => a,
      asc: (a: unknown) => a,
      desc: (a: unknown) => a,
      count: () => "count",
      eq: (...a: unknown[]) => a,
      isNull: (a: unknown) => a,
      sql: () => "sql",
    },
  })
  await mock.module!("@/lib/codex/repo", {
    namedExports: {
      getLiveTaskRow: async (_db: unknown, id: number) => (live.has(id) ? { id } : null),
      appendActivity: async (_db: unknown, row: unknown) => {
        activity.push(row)
      },
    },
  })
  await mock.module!("@/lib/codex/clientExists", { namedExports: { codexClientExists: async () => true } })
  await mock.module!("@/lib/codex/taskVisibility", {
    namedExports: {
      hiddenTaskIds: async (_db: unknown, ids: number[]) => new Set(ids.filter((id) => hidden.has(id))),
      taskVisibilityCondition: async () => undefined,
    },
  })
}

function reset() {
  queue.length = 0
  inserted.length = 0
  activity.length = 0
  live.clear()
  hidden.clear()
  live.add(7)
}

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  fromKind: "task",
  fromId: 7,
  toKind: "mba",
  toRef: "GOLF025",
  label: null,
  createdByEmail: "staff@example.com",
  createdAt: "2026-11-29T00:00:00Z",
  ...over,
})

const input = { kind: "mba" as const, ref: "golf025", label: "IO" }

test("adds a link: canonical MBA, author from the actor, activity in the same transaction", { skip }, async () => {
  const { addTaskLink } = await import("../linksRepo.js")
  reset()
  // resolve target, existing check, count, insert returning
  queue.push([{ mba: "GOLF025" }], [], [{ n: 3 }], [row({ label: "IO" })])
  const res = await addTaskLink(7, input, " Staff@Example.com ")
  assert.equal(res.ok && res.created, true)
  assert.deepEqual(inserted[0], { fromKind: "task", fromId: 7, toKind: "mba", toRef: "GOLF025", label: "IO", ownerEmail: null, createdByEmail: "staff@example.com" })
  assert.equal(activity.length, 1)
  assert.equal((activity[0] as { action: string; actorEmail: string }).action, "link_add")
  assert.equal((activity[0] as { actorEmail: string }).actorEmail, "staff@example.com")
})

test("refuses the 51st link and writes nothing", { skip }, async () => {
  const { addTaskLink } = await import("../linksRepo.js")
  reset()
  queue.push([{ mba: "GOLF025" }], [], [{ n: 50 }])
  assert.deepEqual(await addTaskLink(7, input, "staff@example.com"), { ok: false, reason: "limit" })
  assert.equal(inserted.length, 0)
  assert.equal(activity.length, 0)
})

test("returns an identical link instead of a duplicate, and answers a racing duplicate with the existing row", { skip }, async () => {
  const { addTaskLink } = await import("../linksRepo.js")
  reset()
  queue.push([{ mba: "GOLF025" }], [row({ id: 5 })])
  const same = await addTaskLink(7, input, "staff@example.com")
  assert.equal(same.ok && !same.created && same.link.id, 5)
  assert.equal(inserted.length, 0)

  reset()
  // insert conflicts (no row back), then the re-read finds the other tab's row
  queue.push([{ mba: "GOLF025" }], [], [{ n: 1 }], [], [row({ id: 6 })])
  const raced = await addTaskLink(7, input, "staff@example.com")
  assert.equal(raced.ok && !raced.created && raced.link.id, 6)
  assert.equal(activity.length, 0)
})

test("refuses a hidden or missing task, a missing target and a self link", { skip }, async () => {
  const { addTaskLink } = await import("../linksRepo.js")
  reset()
  hidden.add(7)
  assert.deepEqual(await addTaskLink(7, input, "staff@example.com"), { ok: false, reason: "task_not_found" })
  reset()
  live.clear()
  assert.deepEqual(await addTaskLink(7, input, "staff@example.com"), { ok: false, reason: "task_not_found" })
  reset()
  queue.push([])
  assert.deepEqual(await addTaskLink(7, input, "staff@example.com"), { ok: false, reason: "target_not_found" })
  reset()
  assert.deepEqual(await addTaskLink(7, { kind: "task", ref: "7", label: null }, "staff@example.com"), { ok: false, reason: "self_link" })
  reset()
  live.add(9)
  hidden.add(9)
  assert.deepEqual(await addTaskLink(7, { kind: "task", ref: "9", label: null }, "staff@example.com"), { ok: false, reason: "target_not_found" })
  assert.equal(inserted.length, 0)
})

test("on read, leaves out m365 kinds and task targets the viewer can't see; a hidden task lists nothing", { skip }, async () => {
  const { listTaskLinks } = await import("../linksRepo.js")
  reset()
  hidden.add(9)
  queue.push([
    row({ id: 1 }),
    row({ id: 2, toKind: "task", toRef: "9", label: "Private plan" }),
    row({ id: 3, toKind: "task", toRef: "10" }),
    row({ id: 4, toKind: "m365_mail", toRef: "AAMk" }),
  ])
  const items = await listTaskLinks(7, "staff@example.com")
  assert.deepEqual(items?.map((l) => l.id), [1, 3])

  reset()
  hidden.add(7)
  assert.equal(await listTaskLinks(7, "staff@example.com"), null)
})

test("with codex_m365 on, an email or personal file is blanked for everyone but its owner; site files and Teams show", { skip }, async () => {
  const { listTaskLinks } = await import("../linksRepo.js")
  const rows = () => [
    row({ id: 4, toKind: "m365_mail", toRef: "AAMkSECRET", label: "Pay rise · Ana", ownerEmail: "luke@example.com" }),
    row({ id: 5, toKind: "m365_file", toRef: "me:D/I", label: "notes.docx", ownerEmail: "luke@example.com" }),
    row({ id: 6, toKind: "m365_file", toRef: "site:D/I", label: "IO.pdf", ownerEmail: "luke@example.com" }),
    row({ id: 7, toKind: "m365_message", toRef: "https://teams.microsoft.com/l/message/a/1", label: "Teams message", ownerEmail: "luke@example.com" }),
  ]
  reset()
  queue.push(rows())
  const other = (await listTaskLinks(7, "Brad@Example.com", undefined, { m365: true }))!
  assert.deepEqual(other.map((l) => [l.id, l.to_ref, l.label, l.private ?? false, l.owner_email]), [
    [4, "", null, true, "luke@example.com"],
    [5, "", null, true, "luke@example.com"],
    [6, "site:D/I", "IO.pdf", false, "luke@example.com"],
    [7, "https://teams.microsoft.com/l/message/a/1", "Teams message", false, "luke@example.com"],
  ])
  reset()
  queue.push(rows())
  const own = (await listTaskLinks(7, "LUKE@example.com", undefined, { m365: true }))!
  assert.equal(own[0].label, "Pay rise · Ana")
  assert.equal(own[0].private, undefined)
})

test("an m365 link is owned by the actor, and an owner-only one's activity row records only its kind", { skip }, async () => {
  const { addTaskLink } = await import("../linksRepo.js")
  reset()
  queue.push([], [{ n: 0 }], [row({ id: 9, toKind: "m365_mail", toRef: "AAMkSECRET", label: "Pay rise", ownerEmail: "staff@example.com" })])
  const r = await addTaskLink(7, { kind: "m365_mail", ref: "AAMkSECRET", label: "Pay rise" }, "Staff@Example.com")
  assert.equal(r.ok, true)
  assert.equal((inserted[0] as { ownerEmail: string }).ownerEmail, "staff@example.com")
  assert.deepEqual((activity[0] as { after: unknown }).after, { link_id: 9, kind: "m365_mail", private: true })

  reset()
  queue.push([{ mba: "GOLF025" }], [], [{ n: 0 }], [row({ id: 10 })])
  await addTaskLink(7, input, "staff@example.com")
  assert.equal((inserted[0] as { ownerEmail: unknown }).ownerEmail, null, "app kinds carry no owner")
})
