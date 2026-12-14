/**
 * Pacing pack 3 on a real Postgres: the run file for 0140 + 0141 (twice),
 * Mark as actioned (create, list for a view day, undo keeps the row), page
 * opens (one row per person, page and day, each open adds 1) and My
 * campaigns (followed plus owned, the Data quality owner rule).
 *
 * Skips unless PACING_TEST_DATABASE_URL names a LOCAL database whose name
 * ends in `_pacing_test`. It rebuilds that database's public schema.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, describe, it } from "node:test"

import postgres from "postgres"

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

const RUN_FILE = fs.readFileSync(path.join(process.cwd(), "sql/supabase/2026-12-08_0140_0141_pacing_SUPABASE.sql"), "utf8")
const FOLLOWS = fs.readFileSync(path.join(process.cwd(), "db/migrations/0138_campaign_follows.sql"), "utf8")

const BASE_SQL = `
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
CREATE TABLE public.migration_markers (key text primary key, applied_at timestamptz not null default now(), note text);
CREATE TABLE public.team_members (id bigint generated always as identity primary key, email text not null unique, name text not null, active boolean not null default true);
CREATE TABLE public.client_finance_owners (client_id bigint primary key, team_member_id bigint not null);
CREATE TABLE public.media_plan_masters (id bigint generated always as identity primary key, mba_number text not null unique,
  client_id bigint, published_version_id bigint);
CREATE TABLE public.media_plan_versions (id bigint generated always as identity primary key, master_id bigint, published_by text);
CREATE TABLE public.feature_switches (key text primary key, enabled boolean not null, updated_at timestamptz not null default now(),
  updated_by bigint, updated_by_name text, note text);
INSERT INTO public.team_members (email, name, active) VALUES ('fin@am.test', 'Fin', true), ('sam@am.test', 'Sam', true), ('gone@am.test', 'Gone', false);
INSERT INTO public.client_finance_owners VALUES (1, 1);
INSERT INTO public.media_plan_masters (mba_number, client_id) VALUES ('KRUSTY001', 1), ('KRUSTY002', 2), ('KRUSTY003', 2), ('KRUSTY004', 2);
INSERT INTO public.media_plan_versions (master_id, published_by) VALUES (1, 'sam@am.test'), (2, 'SAM@am.test'), (3, 'gone@am.test'), (4, null);
UPDATE public.media_plan_masters SET published_version_id = id;
`

describe("Pacing pack 3 on Postgres (0140, 0141)", { skip }, () => {
  let sql: ReturnType<typeof postgres>
  let actions: typeof import("@/lib/pacing/lines/lineActions.server")
  let opens: typeof import("@/lib/pacing/pageOpens.server")
  let mine: typeof import("@/lib/pacing/myCampaigns.server")

  before(async () => {
    process.env.DATABASE_URL = URL_!
    sql = postgres(URL_!, { max: 1, onnotice: () => {} })
    await sql.unsafe(BASE_SQL)
    actions = await import("@/lib/pacing/lines/lineActions.server")
    opens = await import("@/lib/pacing/pageOpens.server")
    mine = await import("@/lib/pacing/myCampaigns.server")
  })

  after(async () => {
    await sql?.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;")
    await sql?.end()
    const { closeDb } = await import("@/db")
    await closeDb()
  })

  it("answers not ready before the run file", async () => {
    assert.equal(await actions.listActiveLineActions("2026-12-08"), null)
    assert.deepEqual(
      await actions.createLineAction({ mbaNumber: "krusty001", lineItemId: "x", issueKind: "behind", email: "sam@am.test", name: null, note: null }),
      { status: "missing_table" },
    )
    assert.equal(await opens.recordPacingPageOpen("sam@am.test", "today"), false)
  })

  it("the run file applies after 0140 alone, then is a no-op the second time", async () => {
    await sql.unsafe(fs.readFileSync(path.join(process.cwd(), "db/migrations/0140_pacing_line_actions.sql"), "utf8"))
    await sql.unsafe(RUN_FILE)
    await sql.unsafe(RUN_FILE)
    const markers = await sql`SELECT key FROM public.migration_markers WHERE key LIKE '014%' ORDER BY key`
    assert.deepEqual(markers.map((r) => r.key), ["0140_pacing_line_actions", "0141_pacing_page_opens"])
    const rls = await sql`SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('pacing_line_actions', 'pacing_page_opens') ORDER BY relname`
    assert.deepEqual(rls.map((r) => r.relrowsecurity), [true, true])
  })

  it("marks, lists for the view day, and undo keeps the row", async () => {
    const made = await actions.createLineAction({
      mbaNumber: "krusty001",
      lineItemId: " KRUSTY001SM1 ",
      issueKind: "behind",
      email: "Sam@AM.test",
      name: "Sam",
      note: null,
      today: "2026-12-11",
    })
    assert.equal(made.status, "ok")
    if (made.status !== "ok") return
    assert.equal(made.mark.mbaNumber, "KRUSTY001")
    assert.equal(made.mark.lineItemId, "krusty001sm1")
    assert.equal(made.mark.actionedBy, "sam@am.test")
    assert.equal(made.mark.hiddenUntil, "2026-12-16")
    assert.equal((await actions.listActiveLineActions("2026-12-16"))!.length, 1)
    assert.equal((await actions.listActiveLineActions("2026-12-17"))!.length, 0)
    assert.equal((await actions.listActiveLineActions("2026-12-10"))!.length, 0)
    assert.deepEqual(
      await actions.createLineAction({ mbaNumber: "nope", lineItemId: "x", issueKind: "behind", email: "sam@am.test", name: null, note: null }),
      { status: "not_found" },
    )
    assert.equal(await actions.undoLineAction(made.mark.id, "fin@am.test"), "ok")
    assert.equal(await actions.undoLineAction(made.mark.id, "fin@am.test"), "not_found")
    assert.equal((await actions.listActiveLineActions("2026-12-14"))!.length, 0)
    const [row] = await sql`SELECT undone_by, undone_at IS NOT NULL AS undone FROM public.pacing_line_actions WHERE id = ${made.mark.id}`
    assert.deepEqual({ ...row }, { undone_by: "fin@am.test", undone: true })
  })

  it("counts page opens per person, page and day", async () => {
    await opens.recordPacingPageOpen("Sam@am.test", "today")
    await opens.recordPacingPageOpen("sam@am.test", "today")
    await opens.recordPacingPageOpen("sam@am.test", "lines")
    const rows = await sql`SELECT page, opens FROM public.pacing_page_opens WHERE email = 'sam@am.test' ORDER BY page`
    assert.deepEqual(rows.map((r) => [r.page, r.opens]), [["lines", 1], ["today", 2]])
  })

  it("my campaigns: owned by the finance owner rule, then followed, then the rest of those clients' campaigns", async () => {
    // KRUSTY001 is client 1 (finance owner fin). KRUSTY002 has no finance owner, published by Sam.
    // KRUSTY003 was published by an inactive member; KRUSTY004 has no publisher.
    assert.deepEqual(await mine.listMyCampaigns("fin@am.test"), { mbas: ["krusty001"], followed: 0, owned: 1, sameClient: 0, followsReady: false })
    // Sam owns KRUSTY002; KRUSTY003 and KRUSTY004 are published campaigns of the same client.
    assert.deepEqual(await mine.listMyCampaigns("SAM@am.test"), {
      mbas: ["krusty002", "krusty003", "krusty004"],
      followed: 0,
      owned: 1,
      sameClient: 2,
      followsReady: false,
    })
    await sql.unsafe(FOLLOWS)
    await sql`INSERT INTO public.campaign_follows (mba_number, email) VALUES ('KRUSTY001', 'sam@am.test')`
    // Following KRUSTY001 brings client 1 in too (it has no other campaign).
    assert.deepEqual(await mine.listMyCampaigns("sam@am.test"), {
      mbas: ["krusty001", "krusty002", "krusty003", "krusty004"],
      followed: 1,
      owned: 1,
      sameClient: 2,
      followsReady: true,
    })
  })
})
