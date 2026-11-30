/**
 * `listMyOpenTasksDue` (read module for AVA's My priorities): null with
 * codex_v2 off and nothing read; a bad date throws; the viewer, due date and
 * visibility rule reach the SQL; rows map with title_safe fail-closed.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"
import { setFeatureRowReaderForTests } from "../../features/server.js"
import type { FeatureRow } from "../../features/registry.js"

const skip = mockModuleSkip()

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/db", { namedExports: { getDb: () => ({}), db: {}, schema: {} } })
  await mock.module!("@/lib/db/markers", { namedExports: { isMarkerApplied: async () => true } })
}

function row(key: string, enabled: boolean): FeatureRow {
  return { key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null }
}

test("switch, date check, SQL and mapping", { skip }, async () => {
  const { listMyOpenTasksDue } = await import("../myOpenTasks.js")
  const queries: SQL[] = []
  const exec = {
    execute: async (q: SQL) => {
      queries.push(q)
      return [
        { id: "4", status: "todo", due_on: "2026-12-02", mba_number: "GOLF025", title: "Send wrap", from_meeting: false, title_safe: true },
        { id: 9, status: "waiting", due_on: "2026-11-28", mba_number: "", title: "Chase", from_meeting: true, title_safe: false },
      ]
    },
  }
  await assert.rejects(listMyOpenTasksDue("a@x.au", "7 Dec"), RangeError)

  setFeatureRowReaderForTests(async () => new Map([["codex_v2", row("codex_v2", false)]]))
  try {
    assert.equal(await listMyOpenTasksDue("a@x.au", "2026-12-07", exec), null)
    assert.equal(queries.length, 0)
  } finally {
    setFeatureRowReaderForTests(null)
  }

  setFeatureRowReaderForTests(async () => new Map([["codex_v2", row("codex_v2", true)]]))
  try {
    assert.deepEqual(await listMyOpenTasksDue("  ", "2026-12-07", exec), [])
    const out = await listMyOpenTasksDue(" Luke@X.au ", "2026-12-07", exec)
    assert.deepEqual(out, [
      { id: 4, status: "todo", due_on: "2026-12-02", mba_number: "GOLF025", title: "Send wrap", from_meeting: false, title_safe: true },
      { id: 9, status: "waiting", due_on: "2026-11-28", mba_number: null, title: "Chase", from_meeting: true, title_safe: false },
    ])
    const q = new PgDialect().sqlToQuery(queries.at(-1)!)
    assert.match(q.sql, /t\.status <> 'done'/)
    assert.match(q.sql, /codex_projects vp WHERE vp\.id = t\.project_id/)
    assert.match(q.sql, /is_internal IS NOT TRUE/)
    assert.ok(q.params.includes("luke@x.au"))
    assert.ok(q.params.includes("2026-12-07"))
  } finally {
    setFeatureRowReaderForTests(null)
  }
})
