/**
 * C-412 (S15 Q6): with `billing_partner_pack_one_draft` on, insertDraftPack
 * refuses a second waiting draft for the month (409) and inserts nothing.
 * Off, it inserts as before. Run with --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

let switchOn = false
let waiting: Array<{ id: string }> = []
let inserted = 0
let locked = 0

if (typeof mock.module === "function") {
  const realSchema = await import("@/db/schema")
  await mock.module("@/lib/features/server", {
    namedExports: { isFeatureOn: async (key: string) => key === "billing_partner_pack_one_draft" && switchOn },
  })
  const tx = {
    execute: async () => {
      locked++
      return []
    },
    select: () => ({ from: () => ({ where: () => ({ limit: async () => waiting }) }) }),
    insert: () => ({
      values: () => ({
        returning: async () => {
          inserted++
          return [{ id: "p1" }]
        },
      }),
    }),
  }
  await mock.module("@/db", {
    namedExports: { schema: realSchema, getDb: () => ({ transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) }) },
  })
}

const { insertDraftPack } = await import("../packStore")
const row = { billingMonth: "2026-12", status: "draft" as const, createdBy: "a@b", blobPathname: "x.zip", items: [] }

test("switch off: a second draft is inserted, nothing is locked", { skip }, async () => {
  switchOn = false
  waiting = [{ id: "old" }]
  inserted = 0
  locked = 0
  assert.deepEqual(await insertDraftPack(row), { id: "p1" })
  assert.equal(inserted, 1)
  assert.equal(locked, 0)
})

test("switch on: a waiting draft for the month refuses the build with 409", { skip }, async () => {
  switchOn = true
  waiting = [{ id: "old" }]
  inserted = 0
  await assert.rejects(insertDraftPack(row), (err: { status?: number }) => err.status === 409)
  assert.equal(inserted, 0)
})

test("switch on: no waiting draft, the pack is inserted under the month lock", { skip }, async () => {
  switchOn = true
  waiting = []
  inserted = 0
  locked = 0
  assert.deepEqual(await insertDraftPack(row), { id: "p1" })
  assert.equal(inserted, 1)
  assert.equal(locked, 1)
})
