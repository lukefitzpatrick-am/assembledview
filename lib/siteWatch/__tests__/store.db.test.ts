/**
 * Roz (Site Watch) store against a real Postgres with migration 0122:
 * site sync, enqueue, claim, page saves, grouping, retry, the Roz page
 * read (grouped changes) and the tracked-sites control.
 *
 * Skips unless SITE_WATCH_TEST_DATABASE_URL names a LOCAL database whose
 * name ends in `_test`. It drops and rebuilds that database's public schema.
 * It never reads .env.local.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, describe, it } from "node:test"

import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import * as schema from "@/db/schema"
import type { Db } from "@/db"
import { classifyTestDatabaseUrl } from "../../testing/testDatabaseGuard"
import type { ChangeRow } from "../scan"
import {
  claimNextRun,
  enqueueRuns,
  expireOldQueuedRuns,
  failRun,
  finishRun,
  addSite,
  readRozClients,
  markGroupSeen,
  readRozHeat,
  readRozOverview,
  requeueRun,
  scanStore,
  keyUrlsFor,
  updateSite,
  undoSeen,
  syncSitesFromClients,
} from "../store"

const RAW = process.env.SITE_WATCH_TEST_DATABASE_URL?.trim() ?? ""
const URL_ = RAW && classifyTestDatabaseUrl(RAW).ok && /_test$/.test(new URL(RAW).pathname) ? RAW : null
const skip = URL_ ? false : "set SITE_WATCH_TEST_DATABASE_URL to a local database named *_test"

const BASE_SQL = `
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
DO $$ BEGIN CREATE ROLE ava_readonly; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE public.clients (id bigint primary key, mp_client_name text, website text, is_test_client boolean not null default false, archived_at timestamptz);
INSERT INTO public.clients VALUES
  (4, 'Golf Australia', 'https://golf.com.au/', false),
  (9, 'PGA Australia', 'https://golf.com.au/', false),
  (7, 'Jayco', 'https://www.jayco.com.au', false),
  (8, 'Test client', 'https://test.example/', true),
  (10, 'No site', null, false);
`

describe("site watch store (0122)", { skip }, () => {
  let sqlc: ReturnType<typeof postgres>
  let db: Db
  before(async () => {
    sqlc = postgres(URL_!, { max: 2, onnotice: () => {} })
    await sqlc.unsafe(BASE_SQL)
    await sqlc.unsafe(fs.readFileSync(path.join(process.cwd(), "db/migrations/0122_site_watch.sql"), "utf8"))
    db = drizzle(sqlc, { schema }) as unknown as Db
  })
  after(async () => {
    await sqlc?.end()
  })

  it("adds one site per website, owned by the lowest client id, and never twice", async () => {
    assert.equal(await syncSitesFromClients(db), 2)
    assert.equal(await syncSitesFromClients(db), 0)
    const rows = await sqlc`SELECT client_id, base_url FROM site_watch_sites ORDER BY client_id`
    assert.deepEqual(rows.map((r) => [Number(r.client_id), r.base_url]), [[4, "https://golf.com.au/"], [7, "https://www.jayco.com.au/"]])
  })

  it("queues one run per enabled site per date, claims it once, saves pages and groups wide changes", async () => {
    await sqlc`UPDATE site_watch_sites SET enabled = false WHERE client_id = 7`
    assert.equal(await enqueueRuns(db, "2026-11-25"), 1)
    assert.equal(await enqueueRuns(db, "2026-11-25"), 0)
    const claimed = await claimNextRun(db)
    assert.ok(claimed)
    assert.equal(await claimNextRun(db), null, "running runs are not claimed again")
    const { site, run } = claimed
    const store = scanStore(db)
    run.pageUrls = []
    await store.savePlan(site, run, { robotsTxt: "User-agent: *", sitemapUrls: ["https://golf.com.au/a"], changes: [] })
    const change = (url: string): ChangeRow => ({ url, category: "visual", field: "inline_css", before: "a", after: "b", severity: "low" })
    const snapshot = { fields: { title: "T" } as never, text: "copy", layout: ["main"] }
    for (let i = 0; i < 12; i++) {
      await store.savePage(site, run, `https://golf.com.au/p${i}`, { snapshot, failError: null, changes: [change(`https://golf.com.au/p${i}`)] })
    }
    await store.savePage(site, run, "https://golf.com.au/p0", { snapshot: null, failError: "timed out", changes: [] })
    const loaded = await store.loadPages(site.id, ["https://golf.com.au/p0", "https://golf.com.au/none"])
    assert.equal(loaded.size, 1)
    assert.equal(loaded.get("https://golf.com.au/p0")!.failError, "timed out")
    assert.deepEqual(loaded.get("https://golf.com.au/p0")!.layout, ["main"], "a failed load keeps the snapshot")
    run.nextPage = 12
    await store.saveProgress(run)
    await finishRun(db, run.id)
    const [r] = await sqlc`SELECT status, next_page, finished_at FROM site_watch_runs WHERE id = ${run.id}`
    assert.equal(r!.status, "done")
    assert.equal(r!.next_page, 12)
    const groups = await sqlc`SELECT count(DISTINCT group_key)::int AS g, count(*)::int AS n FROM site_watch_changes WHERE group_key IS NOT NULL`
    assert.deepEqual([groups[0]!.g, groups[0]!.n], [1, 12])
    const [s] = await sqlc`SELECT robots_txt, sitemap_urls FROM site_watch_sites WHERE id = ${site.id}`
    assert.equal(s!.robots_txt, "User-agent: *")
  })

  it("the Roz page read hides low changes by default and shows a grouped change as one row", async () => {
    const hidden = await readRozOverview(db, { includeLow: false, includeSeen: false, days: 14 })
    assert.equal(hidden.changes.length, 0)
    assert.equal(hidden.counts.low, 1, "counts are groups")
    const all = await readRozOverview(db, { includeLow: true, includeSeen: false, days: null })
    assert.equal(all.changes.length, 1)
    assert.equal(all.changes[0]!.pages, 12)
    assert.equal(all.changes[0]!.pageList.length, 12)
    assert.equal(all.changes[0]!.scans, 1)
    assert.equal(all.changes[0]!.before, "a")
    assert.deepEqual(all.sites.map((x) => [x.clientName, x.status]), [["Golf Australia", "done"], ["Jayco", null]])
  })

  it("an error requeues under three attempts and fails at three; a requeued run resumes", async () => {
    assert.equal(await enqueueRuns(db, "2026-11-26"), 1)
    const c = await claimNextRun(db)
    await requeueRun(db, c!.run.id)
    for (let i = 0; i < 3; i++) {
      const again = await claimNextRun(db)
      assert.equal(again!.run.id, c!.run.id)
      assert.equal(await failRun(db, again!.run.id, "boom"), i === 2, "true only on the final failure")
    }
    const [r] = await sqlc`SELECT status, attempts, error FROM site_watch_runs WHERE id = ${c!.run.id}`
    assert.deepEqual([r!.status, r!.attempts, r!.error], ["failed", 3, "boom"])
    assert.equal(await claimNextRun(db), null)
  })

  it("a queued run from an earlier day is failed when the next day is enqueued", async () => {
    await sqlc`INSERT INTO site_watch_runs (site_id, scan_date) SELECT id, '2026-11-27' FROM site_watch_sites WHERE enabled`
    assert.equal(await expireOldQueuedRuns(db, "2026-11-27"), 0, "same day: kept")
    assert.equal(await expireOldQueuedRuns(db, "2026-11-28"), 1)
    const [r] = await sqlc`SELECT status FROM site_watch_runs WHERE scan_date = '2026-11-27'`
    assert.equal(r!.status, "failed")
    await sqlc`DELETE FROM site_watch_runs WHERE scan_date = '2026-11-27'`
  })

  it("groups a value that flips over many days as one row, copy per site as one row, and splits other values", async () => {
    const [site] = await sqlc`SELECT id FROM site_watch_sites WHERE client_id = 4`
    const runIds: number[] = []
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      const [r] = await sqlc`INSERT INTO site_watch_runs (site_id, scan_date, status) VALUES (${site!.id}, ${d}, 'done') RETURNING id`
      runIds.push(Number(r!.id))
    }
    const add = (run: number, url: string, field: string, category: string, severity: string, before: string, after: string) =>
      sqlc`INSERT INTO site_watch_changes (site_id, run_id, url, category, field, severity, before, after)
           VALUES (${site!.id}, ${run}, ${url}, ${category}, ${field}, ${severity}, ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb)`
    await add(runIds[0]!, "https://golf.com.au/", "canonical", "technical", "critical", "https://a.example/", "https://b.example/")
    await add(runIds[1]!, "https://golf.com.au/", "canonical", "technical", "critical", "https://b.example/", "https://a.example/")
    await add(runIds[2]!, "https://golf.com.au/", "canonical", "technical", "critical", "https://a.example/", "https://b.example/")
    // Other pages pointing at the other domain, each with its own address, join the same group (Luke 15 Dec).
    await add(runIds[2]!, "https://golf.com.au/p", "canonical", "technical", "critical", "https://www.a.example/p", "https://b.example/p")
    await add(runIds[2]!, "https://golf.com.au/q", "canonical", "technical", "critical", "https://b.example/q", "https://a.example/q")
    await add(runIds[0]!, "https://golf.com.au/x", "page_text", "content", "medium", "one", "two")
    await add(runIds[2]!, "https://golf.com.au/y", "page_text", "content", "medium", "three", "four")
    await add(runIds[1]!, "https://golf.com.au/", "title", "technical", "high", "Old", "New")
    await add(runIds[2]!, "https://golf.com.au/", "title", "technical", "high", "New", "Newer")
    const { changes, counts } = await readRozOverview(db, { includeLow: false, includeSeen: false, days: 30 })
    const canon = changes.filter((c) => c.field === "canonical")
    assert.equal(canon.length, 1, "a flip back and forth is one row")
    assert.equal(canon[0]!.scans, 3)
    assert.equal(canon[0]!.pages, 3)
    assert.equal(canon[0]!.after, "https://a.example/q", "the newest values show")
    const copy = changes.filter((c) => c.field === "page_text")
    assert.deepEqual([copy.length, copy[0]!.pages, copy[0]!.url], [1, 2, "https://golf.com.au/y"])
    assert.equal(changes.filter((c) => c.field === "title").length, 2, "a different value is another row")
    assert.deepEqual([counts.critical, counts.high, counts.medium], [1, 2, 1])
    assert.equal(changes[0]!.severity, "critical", "most serious first")

    const heat = await readRozHeat(db, "2026-12-02")
    assert.deepEqual(
      heat.filter((h) => h.siteId === Number(site!.id)).sort((a, b) => a.day.localeCompare(b.day)).map((h) => [h.day, h.worst, h.changes]),
      [["2026-12-02", "critical", 2], ["2026-12-03", "critical", 5]],
    )

    const square = await readRozOverview(db, { includeLow: true, includeSeen: true, days: null, siteId: Number(site!.id), day: "2026-12-01" })
    assert.deepEqual(square.changes.map((c) => c.field).sort(), ["canonical", "page_text"], "a heat map square shows that day only")

    const c0 = canon[0]!
    const g = { siteId: c0.siteId, category: c0.category, field: c0.field, severity: c0.severity, key: c0.key, upTo: c0.lastSeen }
    const ids = await markGroupSeen(db, g, { email: "a@x", name: "Sandy C" })
    assert.equal(ids.length, 5)
    assert.equal(await undoSeen(db, ids, "someone@else"), 0, "only the person who marked it can undo")
    assert.equal(await undoSeen(db, ids, "a@x"), 5)
    assert.equal((await readRozOverview(db, { includeLow: false, includeSeen: false, days: 30 })).changes.filter((c) => c.field === "canonical").length, 1, "undo brings it back")
    assert.equal((await markGroupSeen(db, g, { email: "a@x", name: "Sandy C" })).length, 5)
    const after1 = await readRozOverview(db, { includeLow: false, includeSeen: false, days: 30 })
    assert.equal(after1.changes.filter((c) => c.field === "canonical").length, 0, "seen groups hide")
    assert.equal(after1.counts.critical ?? 0, 0)
    const withSeen = await readRozOverview(db, { includeLow: false, includeSeen: true, days: 30 })
    assert.equal(withSeen.changes.find((c) => c.field === "canonical")!.seenBy, "Sandy C")
    await add(runIds[2]!, "https://golf.com.au/", "canonical", "technical", "critical", "https://b.example/", "https://a.example/")
    const back = await readRozOverview(db, { includeLow: false, includeSeen: false, days: 30 })
    assert.equal(back.changes.filter((c) => c.field === "canonical").length, 1, "a new change brings the group back")
    await sqlc`DELETE FROM site_watch_runs WHERE id IN ${sqlc(runIds)}`
  })

  it("the enqueue keeps every old run and change (Q413: kept forever)", async () => {
    const before = (await sqlc`SELECT count(*)::int AS n FROM site_watch_changes`)[0]!.n
    assert.ok(before > 0)
    assert.equal(await enqueueRuns(db, "2030-01-01"), 1)
    assert.equal((await sqlc`SELECT count(*)::int AS n FROM site_watch_changes`)[0]!.n, before)
  })

  it("a site switched off is not queued and keeps its history; a site can be added by hand", async () => {
    const [golf] = await sqlc`SELECT id FROM site_watch_sites WHERE client_id = 4`
    assert.equal(await updateSite(db, Number(golf!.id), { enabled: false }), true)
    assert.equal(await updateSite(db, 999_999, { enabled: false }), false)
    assert.equal(await enqueueRuns(db, "2030-01-02"), 0)
    assert.ok((await sqlc`SELECT count(*)::int AS n FROM site_watch_changes WHERE site_id = ${golf!.id}`)[0]!.n > 0)
    assert.equal(await syncSitesFromClients(db), 0, "the daily sync never turns it back on or adds it again")
    const [g] = await sqlc`SELECT enabled FROM site_watch_sites WHERE id = ${golf!.id}`
    assert.equal(g!.enabled, false)

    const added = await addSite(db, 7, " https://www.jayco.com.au/au/caravans/?utm=x#top ")
    assert.ok("id" in added)
    const [row] = await sqlc`SELECT client_id, label, base_url, url_prefix, enabled FROM site_watch_sites WHERE id = ${added.id}`
    assert.deepEqual([Number(row!.client_id), row!.label, row!.base_url, row!.url_prefix, row!.enabled], [7, "Jayco", "https://www.jayco.com.au/au/caravans/", "/au/caravans/", true])
    assert.deepEqual(await addSite(db, 9, "https://GOLF.com.au/"), { error: "duplicate" })
    assert.deepEqual(await addSite(db, 8, "https://test.example/x"), { error: "no_client" }, "never a test client")
    assert.deepEqual(await addSite(db, 7, "ftp://jayco.com.au/"), { error: "bad_url" })
    const jayco = (await sqlc`SELECT id FROM site_watch_sites WHERE client_id = 7 AND base_url = 'https://www.jayco.com.au/'`)[0]!
    const keys = keyUrlsFor("https://www.jayco.com.au/", ["/caravans", " https://jayco.com.au/about#x ", "/caravans"])
    assert.deepEqual(keys, ["https://www.jayco.com.au/caravans", "https://jayco.com.au/about"])
    assert.equal(keyUrlsFor("https://www.jayco.com.au/", ["https://evil.example/"]), null, "never another site")
    assert.equal(await updateSite(db, Number(jayco.id), { keyUrls: keys!, pageLimit: 20, watchText: false, watchVisual: false }), true)
    const [j] = await sqlc`SELECT key_urls, page_limit, watch_text, watch_visual FROM site_watch_sites WHERE id = ${jayco.id}`
    assert.deepEqual([j!.key_urls, j!.page_limit, j!.watch_text, j!.watch_visual], [keys, 20, false, false])
    const read = await readRozOverview(db, { includeLow: true, includeSeen: true, days: null })
    assert.deepEqual(read.sites.find((x) => x.id === Number(jayco.id))!.keyUrls, keys)
    assert.deepEqual((await readRozClients(db)).map((c) => c.name), ["Golf Australia", "Jayco", "No site", "PGA Australia"])
  })
})
