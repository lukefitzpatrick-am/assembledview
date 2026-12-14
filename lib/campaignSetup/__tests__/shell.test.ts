import assert from "node:assert/strict"
import test from "node:test"

import { createShellWith, nextNumberAfterClash, replayable, REPLAY_WINDOW_MS, type ShellDeps } from "../store.server"
import type { SetupInput } from "../validate"

const input: SetupInput = {
  requestId: "3f2b1c9e-8a7d-4c6b-9e5f-1a2b3c4d5e6f",
  clientId: 7,
  campaignName: "Patty Launch",
  start: "2027-02-01",
  end: "2027-03-31",
  accountLead: "sam@assembledmedia.com.au",
  team: ["sam@assembledmedia.com.au", "jo@assembledmedia.com.au"],
  responseDue: "2027-01-10",
  responseType: "full",
  approvalDue: null,
  budget: null,
  howBriefed: null,
  teamsSkippedReason: null,
  makeTasks: true,
}

const unique = (constraint: string) => Object.assign(new Error("duplicate key"), { code: "23505", constraint_name: constraint, constraint })

function deps(over: Partial<ShellDeps> = {}) {
  const calls: string[] = []
  const d: ShellDeps = {
    now: () => Date.parse("2026-12-10T00:00:00Z"),
    findByRequest: async () => null,
    client: async () => ({ name: "Krusty Krab", code: "KRUSTY" }),
    numbersFor: async () => ["krusty011", "krusty010"],
    insertMaster: async ({ mba }) => {
      calls.push(`master:${mba}`)
      return 99
    },
    insertSetup: async ({ mba }) => {
      calls.push(`setup:${mba}`)
    },
    cancelMaster: async (id) => {
      calls.push(`cancel:${id}`)
    },
    follow: async (_m, e) => {
      calls.push(`follow:${e}`)
      return true
    },
    seedTasks: async () => {
      calls.push("tasks")
      return 14
    },
    ...over,
  }
  return { d, calls }
}

test("makes the next MBA, master then setup row, followers, tasks", async () => {
  const { d, calls } = deps()
  const r = await createShellWith(input, "sam@assembledmedia.com.au", d)
  assert.ok(r.ok)
  assert.equal(r.ok && r.value.mba, "krusty012")
  assert.deepEqual(calls, ["master:krusty012", "setup:krusty012", "follow:sam@assembledmedia.com.au", "follow:jo@assembledmedia.com.au", "tasks"])
})

test("a number clash tries the next number, three times at most", async () => {
  let n = 0
  const { d, calls } = deps({
    insertMaster: async ({ mba }) => {
      calls.push(`master:${mba}`)
      if (n++ < 2) throw unique("media_plan_masters_mba_number_unique")
      return 5
    },
  })
  const r = await createShellWith(input, "a@assembledmedia.com.au", d)
  assert.ok(r.ok && r.value.mba === "krusty014")
  assert.deepEqual(calls.slice(0, 3), ["master:krusty012", "master:krusty013", "master:krusty014"])

  const always = deps({
    insertMaster: async () => {
      throw unique("media_plan_masters_mba_number_unique")
    },
  })
  const r2 = await createShellWith(input, "a@assembledmedia.com.au", always.d)
  assert.equal(r2.ok, false)
  assert.equal(!r2.ok && r2.status, 409)
})

test("the setup row failing cancels the master (never deletes) and raises", async () => {
  const { d, calls } = deps({
    insertSetup: async () => {
      throw new Error("db down")
    },
  })
  await assert.rejects(createShellWith(input, "a@assembledmedia.com.au", d), /db down/)
  assert.ok(calls.includes("cancel:99"))
  assert.ok(!calls.includes("tasks"))
})

test("the same request id inside 10 minutes returns the first campaign; later it is refused", async () => {
  const createdAt = new Date(Date.parse("2026-12-10T00:00:00Z") - 60_000).toISOString()
  const { d, calls } = deps({ findByRequest: async () => ({ mba: "krusty012", masterId: 99, createdAt }) })
  const r = await createShellWith(input, "a@assembledmedia.com.au", d)
  assert.ok(r.ok && r.value.replayed && r.value.mba === "krusty012")
  assert.deepEqual(calls, [])
  const old = deps({ findByRequest: async () => ({ mba: "krusty012", masterId: 99, createdAt: "2026-12-09T00:00:00Z" }) })
  const r2 = await createShellWith(input, "a@assembledmedia.com.au", old.d)
  assert.equal(!r2.ok && r2.status, 409)
  assert.equal(replayable(new Date(0).toISOString(), REPLAY_WINDOW_MS), true)
  assert.equal(replayable(new Date(0).toISOString(), REPLAY_WINDOW_MS + 1), false)
})

test("a double press that raced past the replay check cancels its own master and returns the first", async () => {
  let seen = 0
  const { d, calls } = deps({
    findByRequest: async () => (seen++ === 0 ? null : { mba: "krusty012", masterId: 98, createdAt: "2026-12-10T00:00:00Z" }),
    insertSetup: async () => {
      throw unique("campaign_setups_request_uq")
    },
  })
  const r = await createShellWith(input, "a@assembledmedia.com.au", d)
  assert.ok(r.ok && r.value.replayed && r.value.masterId === 98)
  assert.ok(calls.includes("cancel:99"))
})

test("a client with no code is refused before any write; tasks off makes none", async () => {
  const { d, calls } = deps({ client: async () => ({ name: "Humanforce", code: "" }) })
  const r = await createShellWith(input, "a@assembledmedia.com.au", d)
  assert.equal(r.ok, false)
  assert.deepEqual(calls, [])
  const t = deps()
  await createShellWith({ ...input, makeTasks: false }, "a@assembledmedia.com.au", t.d)
  assert.ok(!t.calls.includes("tasks"))
})

test("nextNumberAfterClash counts the taken number", () => {
  assert.equal(nextNumberAfterClash(["krusty011"], "krusty012", "krusty"), "krusty013")
})
