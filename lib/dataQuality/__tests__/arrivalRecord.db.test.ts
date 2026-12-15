/**
 * Daily arrival record (Q458), the 10:00 email (Q466), the home list (Q452)
 * and "Not ours, ignore" (Q464, 0166) against a real Postgres: migration 0165 (twice), the upsert that
 * keeps the first sync, the once-a-day email claim and the missing list.
 * The Snowflake read and the email send are injected.
 *
 * Skips unless DATA_QUALITY_TEST_DATABASE_URL names a LOCAL database whose
 * name ends in `_dq_test`. It creates and rebuilds a sibling database
 * (`*_arrivals_dq_test`), so it can run beside dataQuality.db.test.ts.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, beforeEach, describe, it, mock } from "node:test"

import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import * as schema from "@/db/schema"
import type { Db } from "@/db"
import { classifyTestDatabaseUrl } from "@/lib/testing/testDatabaseGuard"

import { ignoreName, liveIgnoredKeys, listIgnoredNames, restoreIgnoredName } from "../ignoredNames.server.js"
import { buildLateEmail, listMissingToday, recordArrivals, withFirstSyncs, type ArrivalRow } from "../arrivalRecord.server.js"
import type { SourceArrivalRead } from "../sourceArrival.js"

const RAW_URL = process.env.DATA_QUALITY_TEST_DATABASE_URL?.trim() ?? ""
const URL_ = (() => {
  if (!RAW_URL || !classifyTestDatabaseUrl(RAW_URL).ok) return null
  try {
    return new URL(RAW_URL).pathname.endsWith("_dq_test") ? RAW_URL : null
  } catch {
    return null
  }
})()
const skip = URL_ ? false : "set DATA_QUALITY_TEST_DATABASE_URL to a local database named *_dq_test"

const MIGRATION = fs.readFileSync(path.join(process.cwd(), "db/migrations/0165_data_source_arrivals.sql"), "utf8")
const MIGRATION_0166 = fs.readFileSync(path.join(process.cwd(), "db/migrations/0166_data_source_ignored_names.sql"), "utf8")
const BASE_SQL = `
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
CREATE TABLE public.migration_markers (key text PRIMARY KEY, note text, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.report_digest_sends (kind text NOT NULL, period_start date NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(),
  recipients text[] NOT NULL, run_count integer NOT NULL, PRIMARY KEY (kind, period_start));
`

// Tue 15 Dec 2026, AEDT (UTC+11).
const at = (hhmm: string) => new Date(`2026-12-15T${hhmm}:00+11:00`)
const days = (rows: number) =>
  Array.from({ length: 8 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, "0")}`, rows, matchedRows: rows, impressions: 0, spend: 0 }))
const read = (key: SourceArrivalRead["key"], syncedAt: string | null, liveLines: number, rows = 10): SourceArrivalRead => ({
  key,
  days: days(rows),
  syncedAt,
  liveLines,
  lastFile: null,
})

describe("withFirstSyncs and the email (pure)", () => {
  it("keeps a stored first sync, else takes today's sync, never yesterday's", () => {
    const out = withFirstSyncs(
      [read("meta", "2026-12-15 09:00", 1), read("reddit", "2026-12-15 04:00", 0), read("tiktok", "2026-12-14 05:12", 1)],
      new Map([["meta", "2026-12-15 07:10"]]),
      "2026-12-15",
    )
    assert.deepEqual(
      out.map((r) => r.firstSyncedAt),
      ["2026-12-15 07:10", "2026-12-15 04:00", null],
    )
  })

  it("the email names each source with its state and links the page", () => {
    const rows: ArrivalRow[] = [
      { sourceKey: "meta", state: "late", syncedAt: "2026-12-15 07:10", firstSyncedAt: "2026-12-15 07:10", rowsYesterday: 4, liveLines: 2 },
      { sourceKey: "google_ads", state: "missing", syncedAt: null, firstSyncedAt: null, rowsYesterday: 0, liveLines: 1 },
    ]
    const e = buildLateEmail(rows, "https://app.test/")
    assert.equal(e.subject, "Data check: Meta, Google Ads are missing or late")
    assert.match(e.text, /Google Ads: .*No sync seen\. 1 live plan line\./)
    assert.match(e.html, /href="https:\/\/app\.test\/data-quality\/sources"/)
  })

  it("outside 05:00 to 14:59 nothing is read", async () => {
    const readFn = mock.fn(async () => [])
    assert.deepEqual(await recordArrivals(at("04:30"), { read: readFn, db: { execute: async () => [] } as never }), { skipped: "outside hours" })
    assert.equal(readFn.mock.callCount(), 0)
  })
})

describe("Daily arrival record on Postgres (0165)", { skip }, () => {
  let client: ReturnType<typeof postgres>
  let db: Db
  const send = mock.fn(async (_e: { to: string[]; subject: string }) => {})
  const io = (reads: SourceArrivalRead[]) => ({ read: async () => reads, db, send, recipients: ["ops@am.test"], baseUrl: "https://app.test" })

  before(async () => {
    const sibling = new URL(URL_!)
    sibling.pathname = sibling.pathname.replace(/_dq_test$/, "_arrivals_dq_test")
    const admin = postgres(URL_!, { max: 1, onnotice: () => {} })
    const name = sibling.pathname.slice(1)
    const [has] = await admin`SELECT count(*)::int AS n FROM pg_database WHERE datname = ${name}`
    if (!has!.n) await admin.unsafe(`CREATE DATABASE "${name}"`)
    await admin.end()
    client = postgres(sibling.toString(), { max: 1, onnotice: () => {} })
    db = drizzle(client, { schema }) as unknown as Db
  })
  beforeEach(async () => {
    await client.unsafe(BASE_SQL)
    await client.unsafe(MIGRATION)
    await client.unsafe(MIGRATION_0166)
    send.mock.resetCalls()
  })
  after(async () => {
    await client?.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;")
    await client?.end()
  })

  it("the migration runs twice and RLS is on", async () => {
    await client.unsafe(MIGRATION)
    const [m] = await client`SELECT count(*)::int AS n FROM public.migration_markers WHERE key = '0165_data_source_arrivals'`
    assert.equal(m!.n, 1)
    const [rls] = await client`SELECT relrowsecurity FROM pg_class WHERE relname = 'data_source_arrivals'`
    assert.equal(rls!.relrowsecurity, true)
  })

  it("no table: skips before the Snowflake read", async () => {
    await client.unsafe("DROP TABLE public.data_source_arrivals")
    const readFn = mock.fn(async () => [])
    assert.deepEqual(await recordArrivals(at("07:30"), { read: readFn, db }), { skipped: "no table" })
    assert.equal(readFn.mock.callCount(), 0)
    assert.deepEqual(await listMissingToday(at("07:30"), db), [])
  })

  it("keeps the first sync, emails once from 10:00, and lists missing sources", async () => {
    const morning = [
      read("meta", "2026-12-15 07:10", 2), // first sync after 07:00: late
      read("google_ads", "2026-12-14 01:08", 1), // no sync today, a live line: missing
      read("reddit", "2026-12-14 04:00", 0), // no sync today, nothing live: quiet
    ]
    assert.deepEqual(await recordArrivals(at("07:30"), io(morning)), { recorded: 11, emailed: { fivetran: "not yet", files: "not yet" } })

    // Meta syncs again at 09:00: still late on its first sync.
    morning[0] = read("meta", "2026-12-15 09:00", 2)
    assert.deepEqual(await recordArrivals(at("10:15"), io(morning)), { recorded: 11, emailed: { fivetran: "sent", files: "not yet" } })
    const states = await client`SELECT source_key, state, synced_at, first_synced_at FROM public.data_source_arrivals
      WHERE source_key IN ('meta', 'google_ads', 'reddit') ORDER BY source_key`
    assert.deepEqual(
      states.map((r) => [r.source_key, r.state, r.synced_at, r.first_synced_at]),
      [
        ["google_ads", "missing", "2026-12-14 01:08", null],
        ["meta", "late", "2026-12-15 09:00", "2026-12-15 07:10"],
        ["reddit", "quiet", "2026-12-14 04:00", null],
      ],
    )
    assert.equal(send.mock.callCount(), 1)
    assert.deepEqual(send.mock.calls[0]!.arguments[0].to, ["ops@am.test"])
    assert.match(send.mock.calls[0]!.arguments[0].subject, /Meta.*Google Ads|Google Ads.*Meta/)
    const [claim] = await client`SELECT recipients, run_count FROM public.report_digest_sends WHERE kind = 'data_source_late'`
    assert.deepEqual(claim!.recipients, ["ops@am.test"])

    assert.deepEqual(await recordArrivals(at("11:15"), io(morning)), { recorded: 11, emailed: { fivetran: "already decided", files: "nothing late" } })
    assert.equal(send.mock.callCount(), 1)

    assert.deepEqual(await listMissingToday(at("11:00"), db), [{ sourceKey: "google_ads", label: "Google Ads", syncedAt: "2026-12-14 01:08" }])
  })

  it("email files are judged at 11:00 in their own email; a failed send frees the day", async () => {
    const files = [read("meta", "2026-12-15 06:40", 2), read("channel_factory", "2026-12-14 10:05", 3)]
    assert.deepEqual(((await recordArrivals(at("10:30"), io(files))) as { emailed: unknown }).emailed, { fivetran: "nothing late", files: "not yet" })
    send.mock.mockImplementationOnce(async () => {
      throw new Error("mail down")
    })
    await assert.rejects(recordArrivals(at("11:05"), io(files)), /mail down/) // 11:00 itself is still inside the hour of grace
    const claims = await client`SELECT kind FROM public.report_digest_sends ORDER BY kind`
    assert.deepEqual(claims.map((c) => c.kind), ["data_source_late"])
    assert.deepEqual(((await recordArrivals(at("11:30"), io(files))) as { emailed: unknown }).emailed, { fivetran: "already decided", files: "sent" })
    assert.match(send.mock.calls.at(-1)!.arguments[0].subject, /^Data check: Channel Factory is missing or late$/)
  })

  it("all fine at 10:00: no email, and the day is decided", async () => {
    const fine = [read("meta", "2026-12-15 06:40", 2)]
    assert.deepEqual(await recordArrivals(at("10:00"), io(fine)), { recorded: 11, emailed: { fivetran: "nothing late", files: "not yet" } })
    assert.equal(send.mock.callCount(), 0)
    const [claim] = await client`SELECT recipients FROM public.report_digest_sends WHERE kind = 'data_source_late'`
    assert.deepEqual(claim!.recipients, [])
  })

  it("ignore needs no duplicate, restore keeps the row as history, and a name can be ignored again (0166)", async () => {
    await client.unsafe(MIGRATION_0166)
    const [m] = await client`SELECT count(*)::int AS n FROM public.migration_markers WHERE key = '0166_data_source_ignored_names'`
    assert.equal(m!.n, 1)
    const input = { channel: "Social - Meta", platformEntityId: "123", name: "socia", reason: "Not our client" }
    const first = await ignoreName(input, "a@am.test", db)
    assert.equal(typeof first, "object")
    assert.equal(await ignoreName(input, "b@am.test", db), "already ignored")
    assert.deepEqual([...(await liveIgnoredKeys(db))], ["Social - Meta|123"])
    await assert.rejects(ignoreName({ ...input, platformEntityId: "456", reason: "  " }, "a@am.test", db))

    const id = (first as { id: number }).id
    assert.equal(await restoreIgnoredName(id, "b@am.test", db), true)
    assert.equal(await restoreIgnoredName(id, "b@am.test", db), false)
    assert.equal((await liveIgnoredKeys(db)).size, 0)
    const again = await ignoreName(input, "c@am.test", db)
    const list = await listIgnoredNames(db)
    assert.deepEqual(
      list.map((i) => [i.id, i.ignoredBy, i.restoredBy]),
      [[(again as { id: number }).id, "c@am.test", null], [id, "a@am.test", "b@am.test"]],
    )
  })

  it("before 0166 the reads are empty and a write says no table", async () => {
    await client.unsafe("DROP TABLE public.data_source_ignored_names")
    assert.deepEqual(await listIgnoredNames(db), [])
    assert.equal((await liveIgnoredKeys(db)).size, 0)
    assert.equal(await ignoreName({ channel: "c", platformEntityId: "e", name: null, reason: "r" }, "a@am.test", db), "no table")
    assert.equal(await restoreIgnoredName(1, "a@am.test", db), false)
  })
})
