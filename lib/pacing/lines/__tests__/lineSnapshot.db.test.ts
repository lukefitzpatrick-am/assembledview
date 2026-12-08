/**
 * Stored Pacing lines (0142) on a real Postgres: before the run file every
 * call is quiet and reads null; the run file applies twice; a row is read
 * only for its own view day and count-to day; a second store overwrites;
 * clear empties it.
 *
 * Skips unless PACING_TEST_DATABASE_URL names a LOCAL database whose name
 * ends in `_pacing_test`. It runs in a sibling database (`..._lines_pacing_test`,
 * created when missing) so it never collides with the pack 3 file running
 * beside it, and rebuilds that sibling's public schema.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, describe, it } from "node:test"

import postgres from "postgres"

import type { PacingLine } from "@/lib/pacing/lines/types"
import { classifyTestDatabaseUrl } from "@/lib/testing/testDatabaseGuard"

const RAW_URL = process.env.PACING_TEST_DATABASE_URL?.trim() ?? ""
const URL_ = (() => {
  if (!RAW_URL || !classifyTestDatabaseUrl(RAW_URL).ok) return null
  try {
    return new URL(RAW_URL).pathname.endsWith("_pacing_test") ? RAW_URL : null
  } catch {
    return null
  }
})()
const skip = URL_ ? false : "set PACING_TEST_DATABASE_URL to a local database named *_pacing_test"

const RUN_FILE = fs.readFileSync(
  path.join(process.cwd(), "sql/supabase/2026-12-08_0142_pacing_line_snapshots_SUPABASE.sql"),
  "utf8",
)
const KEY = { scopeKey: "all", asOfDate: "2026-12-08", countToDate: "2026-12-07" }
const line = (id: string) => ({ lineItemId: id, mba: "KRUSTY001" }) as unknown as PacingLine

describe("Stored Pacing lines on Postgres (0142)", { skip }, () => {
  let sql: ReturnType<typeof postgres>
  let store: typeof import("@/lib/pacing/lines/lineSnapshotStore")

  before(async () => {
    const own = new URL(URL_!)
    const name = own.pathname.slice(1).replace(/_pacing_test$/, "_lines_pacing_test")
    own.pathname = `/${name}`
    const admin = postgres(URL_!, { max: 1, onnotice: () => {} })
    const [exists] = await admin`SELECT 1 FROM pg_database WHERE datname = ${name}`
    if (!exists) await admin.unsafe(`CREATE DATABASE "${name}"`)
    await admin.end()
    process.env.DATABASE_URL = own.toString()
    sql = postgres(own.toString(), { max: 1, onnotice: () => {} })
    await sql.unsafe(`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;
      CREATE TABLE public.migration_markers (key text primary key, applied_at timestamptz not null default now(), note text);`)
    store = await import("@/lib/pacing/lines/lineSnapshotStore")
  })

  after(async () => {
    await sql?.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;")
    await sql?.end()
    const { closeDb } = await import("@/db")
    await closeDb()
  })

  it("reads null and writes nothing before the run file", async () => {
    await store.storeLineSnapshot({ ...KEY, lines: [line("a")] })
    await store.clearLineSnapshots()
    assert.equal(await store.readLineSnapshot(KEY), null)
  })

  it("applies the run file twice", async () => {
    await sql.unsafe(RUN_FILE)
    await sql.unsafe(RUN_FILE)
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.migration_markers WHERE key = '0142_pacing_line_snapshots'`
    assert.equal(n, 1)
  })

  it("reads a row only for its own view day and count-to day", async () => {
    await store.storeLineSnapshot({ ...KEY, lines: [line("a"), line("b")] })
    const hit = await store.readLineSnapshot(KEY)
    assert.deepEqual(hit?.lines.map((l) => l.lineItemId), ["a", "b"])
    assert.equal(await store.readLineSnapshot({ ...KEY, asOfDate: "2026-12-09" }), null)
    assert.equal(await store.readLineSnapshot({ ...KEY, countToDate: "2026-12-08" }), null)
    assert.equal(await store.readLineSnapshot({ ...KEY, scopeKey: "krusty" }), null)
  })

  it("a row older than 4 hours is not served", async () => {
    await sql`UPDATE public.pacing_line_snapshots SET generated_at = now() - interval '5 hours'`
    assert.equal(await store.readLineSnapshot(KEY), null)
    await store.storeLineSnapshot({ ...KEY, lines: [line("a")] })
    assert.ok(await store.readLineSnapshot(KEY), "a fresh store serves again")
  })

  it("a second store overwrites, so the table keeps one row per scope", async () => {
    await store.storeLineSnapshot({ ...KEY, asOfDate: "2026-12-09", countToDate: "2026-12-08", lines: [line("c")] })
    const [{ n, count }] = await sql`SELECT count(*)::int AS n, max(line_count) AS count FROM public.pacing_line_snapshots`
    assert.equal(n, 1)
    assert.equal(count, 1)
    assert.equal(await store.readLineSnapshot(KEY), null)
  })

  it("clear empties it", async () => {
    await store.clearLineSnapshots()
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.pacing_line_snapshots`
    assert.equal(n, 0)
  })
})
