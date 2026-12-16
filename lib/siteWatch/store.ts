/**
 * Site Watch database reads and writes (migration 0122). Only called with
 * the switch site_watch on, which needs the marker 0122_site_watch. Every
 * function takes the database so a local Postgres test can pass its own.
 */
import "server-only"

import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm"

import { schema, type Db } from "@/db"
import { rowsOf } from "@/lib/xero/dbRows"

import type { ChangeRow, RunRow, ScanStore, SiteRow, StoredPage } from "./scan"
import { sitesFromClients } from "./sites"

const { siteWatchSites: sites, siteWatchRuns: runs, siteWatchPages: pages, siteWatchChanges: changes } = schema

/** A run left `running` this long is taken back (the worker died mid-group). */
const STUCK_MINUTES = 10
const MAX_ATTEMPTS = 3
/** More than this many identical changes in one run are grouped (brief 5.5). */
const GROUP_OVER = 10

/** Adds a site for each client website no site has yet. Never changes an existing site. */
export async function syncSitesFromClients(db: Db): Promise<number> {
  const rows = await db
    .select({ id: schema.clients.id, name: schema.clients.mpClientName, website: schema.clients.website })
    .from(schema.clients)
    .where(and(eq(schema.clients.isTestClient, false), isNull(schema.clients.archivedAt)))
  const fresh = sitesFromClients(rows)
  if (!fresh.length) return 0
  const inserted = await db.insert(sites).values(fresh).onConflictDoNothing().returning({ id: sites.id })
  return inserted.length
}

/**
 * A queued run from an earlier day never ran (the worker window was full).
 * It is failed, not kept, so the backlog cannot grow and two runs of one
 * site never compare against the same snapshot. Returns how many.
 */
export async function expireOldQueuedRuns(db: Db, scanDate: string): Promise<number> {
  const result = await db.execute(sql`
    UPDATE site_watch_runs
    SET status = 'failed', error = 'Not reached before the next day''s scan', finished_at = now()
    WHERE status = 'queued' AND scan_date < ${scanDate}::date
    RETURNING id
  `)
  return rowsOf(result).length
}

/** One queued run per enabled site for the Melbourne date; a second call adds none. Archived clients' sites are skipped (Q711). */
export async function enqueueRuns(db: Db, scanDate: string): Promise<number> {
  const result = await db.execute(sql`
    INSERT INTO site_watch_runs (site_id, scan_date)
    SELECT s.id, ${scanDate}::date FROM site_watch_sites s
    LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.enabled AND c.archived_at IS NULL
    ON CONFLICT (site_id, scan_date) DO NOTHING
    RETURNING id
  `)
  return rowsOf(result).length
}

export async function resetStuckRuns(db: Db): Promise<void> {
  await db.execute(sql`
    UPDATE site_watch_runs
    SET attempts = attempts + 1,
        status = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'queued' END,
        error = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN 'Stopped: the worker timed out three times' ELSE error END,
        finished_at = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN now() ELSE NULL END
    WHERE status = 'running' AND started_at < now() - make_interval(mins => ${STUCK_MINUTES})
  `)
}

/** Claims the oldest queued run (SKIP LOCKED). `started_at` is the latest claim, for the stuck rule. */
export async function claimNextRun(db: Db): Promise<{ site: SiteRow; run: RunRow } | null> {
  const claimed = await db.transaction(async (tx) => {
    const result = await tx.execute(sql`
      UPDATE site_watch_runs SET status = 'running', started_at = now()
      WHERE id = (
        SELECT id FROM site_watch_runs WHERE status = 'queued'
        ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `)
    return rowsOf<{ id: number | string }>(result)[0]
  })
  if (!claimed) return null
  const [run] = await db.select().from(runs).where(eq(runs.id, Number(claimed.id)))
  const [site] = run ? await db.select().from(sites).where(eq(sites.id, run.siteId)) : []
  if (!run || !site) return null
  return {
    site: {
      id: site.id,
      baseUrl: site.baseUrl,
      urlPrefix: site.urlPrefix,
      sitemapUrl: site.sitemapUrl,
      robotsUrl: site.robotsUrl,
      keyUrls: site.keyUrls,
      pageLimit: site.pageLimit,
      ignoreSelectors: site.ignoreSelectors,
      watchText: site.watchText,
      watchVisual: site.watchVisual,
      robotsTxt: site.robotsTxt,
      sitemapUrls: site.sitemapUrls,
    },
    run: {
      id: run.id,
      pageUrls: run.pageUrls,
      nextPage: run.nextPage,
      cssHashes: run.cssHashes,
      pagesChecked: run.pagesChecked,
      pagesChanged: run.pagesChanged,
      pagesFailed: run.pagesFailed,
      flags: run.flags,
    },
  }
}

function changeValues(siteId: number, runId: number, list: readonly ChangeRow[]) {
  return list.map((c) => ({
    siteId,
    runId,
    url: c.url,
    category: c.category,
    field: c.field,
    severity: c.severity,
    before: c.before ?? null,
    after: c.after ?? null,
    diff: c.diff ?? null,
  }))
}

function progressValues(run: RunRow) {
  return {
    pageUrls: run.pageUrls,
    nextPage: run.nextPage,
    cssHashes: run.cssHashes,
    pagesChecked: run.pagesChecked,
    pagesChanged: run.pagesChanged,
    pagesFailed: run.pagesFailed,
    flags: run.flags,
  }
}

export function scanStore(db: Db): ScanStore {
  return {
    async savePlan(site, run, plan) {
      await db.transaction(async (tx) => {
        if (plan.changes.length) await tx.insert(changes).values(changeValues(site.id, run.id, plan.changes))
        await tx
          .update(sites)
          .set({
            ...(plan.robotsTxt !== null ? { robotsTxt: plan.robotsTxt } : {}),
            ...(plan.sitemapUrls !== null ? { sitemapUrls: plan.sitemapUrls } : {}),
            updatedAt: sql`now()`,
          })
          .where(eq(sites.id, site.id))
        await tx.update(runs).set(progressValues(run)).where(eq(runs.id, run.id))
      })
    },

    async loadPages(siteId, urls) {
      const rows = urls.length
        ? await db.select().from(pages).where(and(eq(pages.siteId, siteId), inArray(pages.url, urls)))
        : []
      return new Map<string, StoredPage>(
        rows.map((r) => [
          r.url,
          {
            fields: r.fields as StoredPage["fields"],
            text: r.pageText ?? "",
            layout: r.layout ? r.layout.split("\n") : [],
            failError: r.failError,
          },
        ]),
      )
    },

    async savePage(site, run, url, page) {
      await db.transaction(async (tx) => {
        if (page.changes.length) await tx.insert(changes).values(changeValues(site.id, run.id, page.changes))
        const stamp = {
          failError: page.failError,
          lastRunId: run.id,
          lastCheckedAt: sql`now()`,
          ...(page.changes.length ? { lastChangedAt: sql`now()` } : {}),
        }
        if (!page.snapshot) {
          // A failed load never overwrites the last good snapshot.
          await tx.update(pages).set(stamp).where(and(eq(pages.siteId, site.id), eq(pages.url, url)))
          return
        }
        const snap = { fields: page.snapshot.fields, pageText: page.snapshot.text, layout: page.snapshot.layout.join("\n") }
        await tx
          .insert(pages)
          .values({ siteId: site.id, url, ...snap, ...stamp })
          .onConflictDoUpdate({ target: [pages.siteId, pages.url], set: { ...snap, ...stamp } })
      })
    },

    async saveProgress(run) {
      await db.update(runs).set(progressValues(run)).where(eq(runs.id, run.id))
    },
  }
}

/** Groups any change that hit more than ten pages in the run. */
async function groupChanges(tx: Pick<Db, "execute">, runId: number): Promise<void> {
  await tx.execute(sql`
      UPDATE site_watch_changes c SET group_key = g.key
      FROM (
        SELECT c2.field || ':' || md5(coalesce(c2.before::text, '') || '|' || coalesce(c2.after::text, '') || '|' || coalesce(c2.diff::text, '')) AS key,
               array_agg(c2.id) AS ids
        FROM site_watch_changes c2
        WHERE c2.run_id = ${runId} AND c2.url IS NOT NULL
        GROUP BY 1
        HAVING count(*) > ${GROUP_OVER}
      ) g
      WHERE c.id = ANY (g.ids)
    `)
}

/** Marks a run done and groups its changes. */
export async function finishRun(db: Db, runId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await groupChanges(tx, runId)
    await tx.update(runs).set({ status: "done", finishedAt: sql`now()`, error: null }).where(eq(runs.id, runId))
  })
}

/** Back to the queue: the run ran out of time and resumes on the next worker call. */
export async function requeueRun(db: Db, runId: number): Promise<void> {
  await db.update(runs).set({ status: "queued" }).where(eq(runs.id, runId))
}

/**
 * An error: queued again under three attempts, failed at three. Returns
 * true when the run is now failed; its saved changes are grouped then, so
 * its Critical ones can still be emailed.
 */
export async function failRun(db: Db, runId: number, error: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`
      UPDATE site_watch_runs
      SET attempts = attempts + 1,
          error = ${error.slice(0, 500)},
          status = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'queued' END,
          finished_at = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN now() ELSE NULL END
      WHERE id = ${runId}
      RETURNING status
    `)
    const failed = rowsOf<{ status: string }>(result)[0]?.status === "failed"
    if (failed) await groupChanges(tx, runId)
    return failed
  })
}

export type CriticalChange = { url: string | null; field: string; before: unknown; after: unknown; groupKey: string | null }

/** The run's site label, client name and Critical changes, unless its email went already. */
export async function criticalForEmail(
  db: Db,
  runId: number,
): Promise<{ label: string; clientName: string | null; baseUrl: string; changes: CriticalChange[] } | null> {
  const [head] = await db
    .select({ label: sites.label, baseUrl: sites.baseUrl, clientName: schema.clients.mpClientName, emailedAt: runs.emailedAt })
    .from(runs)
    .innerJoin(sites, eq(sites.id, runs.siteId))
    .leftJoin(schema.clients, eq(schema.clients.id, sites.clientId))
    .where(eq(runs.id, runId))
  if (!head || head.emailedAt) return null
  const list = await db
    .select({ url: changes.url, field: changes.field, before: changes.before, after: changes.after, groupKey: changes.groupKey })
    .from(changes)
    .where(and(eq(changes.runId, runId), eq(changes.severity, "critical")))
    .orderBy(changes.id)
  return list.length ? { label: head.label, clientName: head.clientName, baseUrl: head.baseUrl, changes: list } : null
}

export async function markEmailed(db: Db, runId: number): Promise<void> {
  await db.update(runs).set({ emailedAt: sql`now()` }).where(eq(runs.id, runId))
}


export type RozSiteRow = {
  id: number
  label: string
  baseUrl: string
  enabled: boolean
  keyUrls: string[]
  pageLimit: number
  watchText: boolean
  watchVisual: boolean
  clientName: string | null
  scanDate: string | null
  status: string | null
  pagesChecked: number | null
  pagesChanged: number | null
  pagesFailed: number | null
  flags: string[] | null
  error: string | null
}

export type RozChangeRow = {
  /** Identifies the group for Mark seen: md5 of its value key. */
  key: string
  siteId: number
  site: string
  /** The newest page it was seen on; null = the whole site (robots.txt, sitemap). */
  url: string | null
  pages: number
  /** Up to 20 of the pages it was seen on. */
  pageList: string[]
  /** How many daily scans saw it. */
  scans: number
  category: string
  field: string
  severity: string
  firstSeen: string
  lastSeen: string
  /** Newest before, after and line diff (scanned values: render escaped). */
  before: unknown
  after: unknown
  diff: { lines?: string[]; total?: number } | null
  /** Every change in the group is marked seen. */
  seen: boolean
  seenBy: string | null
  seenAt: string | null
}

/** Periods the Roz page offers, in days; null = everything (Q413: kept forever). */
export const ROZ_PERIODS = [14, 30, 90, null] as const
export type RozPeriod = (typeof ROZ_PERIODS)[number]
const ROZ_CHANGE_LIMIT = 500

/**
 * One group per site, category, field and severity, plus a value key:
 * - copy and visual fields: none, so all of a site's copy changes are one group;
 * - canonical and final URL: the two hosts (without www.) taken either way
 *   round, so a site whose pages point at another domain is one group, not
 *   one per page (Luke 15 Dec: 345 Malaysia Airlines rows);
 * - every other field: the before/after pair taken either way round, so a
 *   value that flips back and forth is one group (Q414).
 * Alias `ch` = site_watch_changes. Mark seen uses the same key.
 */
const HOST = (v: SQL) => sql`regexp_replace(lower(coalesce(substring(${v} from '^https?://([^/:?#]+)'), '')), '^www[.]', '')`
const VALUE_KEY = sql`CASE WHEN ch.field = 'page_text' OR ch.category = 'visual' THEN ''
  WHEN ch.field IN ('canonical', 'final_url') THEN
    least(${HOST(sql`ch.before #>> '{}'`)}, ${HOST(sql`ch.after #>> '{}'`)})
    || '|' || greatest(${HOST(sql`ch.before #>> '{}'`)}, ${HOST(sql`ch.after #>> '{}'`)})
  ELSE least(coalesce(ch.before::text, ''), coalesce(ch.after::text, ''))
       || '|' || greatest(coalesce(ch.before::text, ''), coalesce(ch.after::text, '')) END`

function cut(v: unknown): unknown {
  if (typeof v === "string") return v.length > 300 ? `${v.slice(0, 300)}…` : v
  if (Array.isArray(v)) return v.slice(0, 20).map(cut)
  return v
}

export type RozFilter = {
  includeLow: boolean
  includeSeen: boolean
  days: RozPeriod
  /** A heat map square: one site's changes from one scan date. */
  siteId?: number | null
  day?: string | null
}

/**
 * The Roz page (/site-watch): every site with its latest run, and the
 * grouped changes in the period. Each group carries its page count, scan
 * count, first and last seen, the newest before, after and diff (cut so
 * page text never travels whole) and whether it is all marked seen (Q416:
 * a group comes back when a new change joins it). Counts are unseen groups
 * per severity, low included.
 */
export async function readRozOverview(
  db: Db,
  f: RozFilter,
): Promise<{ sites: RozSiteRow[]; changes: RozChangeRow[]; counts: Record<string, number> }> {
  const square = f.siteId && f.day ? sql`AND ch.run_id IN (SELECT id FROM site_watch_runs WHERE site_id = ${f.siteId} AND scan_date = ${f.day}::date)` : sql``
  const [siteRows, changeRows] = await Promise.all([
    db.execute(sql`
      SELECT s.id::int AS id, s.label, s.base_url AS "baseUrl", s.enabled, c.mp_client_name AS "clientName",
             s.key_urls AS "keyUrls", s.page_limit AS "pageLimit", s.watch_text AS "watchText", s.watch_visual AS "watchVisual",
             r.scan_date::text AS "scanDate", r.status, r.pages_checked AS "pagesChecked",
             r.pages_changed AS "pagesChanged", r.pages_failed AS "pagesFailed", r.flags, r.error
      FROM site_watch_sites s
      LEFT JOIN clients c ON c.id = s.client_id
      LEFT JOIN LATERAL (
        SELECT * FROM site_watch_runs x WHERE x.site_id = s.id ORDER BY x.scan_date DESC LIMIT 1
      ) r ON true
      ORDER BY c.mp_client_name NULLS LAST, s.label
    `),
    db.execute(sql`
      WITH g AS (
        SELECT ch.*, s.label AS site, ${VALUE_KEY} AS value_key
        FROM site_watch_changes ch
        JOIN site_watch_sites s ON s.id = ch.site_id
        WHERE (${f.days}::int IS NULL OR ch.detected_at > now() - make_interval(days => ${f.days}::int))
        ${square}
      )
      SELECT md5(value_key) AS key, site_id::int AS "siteId", site, category, field, severity,
             (array_agg(url ORDER BY detected_at DESC, id DESC))[1] AS url,
             count(DISTINCT url)::int AS pages,
             coalesce((array_agg(DISTINCT url) FILTER (WHERE url IS NOT NULL))[1:20], '{}') AS "pageList",
             count(DISTINCT run_id)::int AS scans,
             to_json(min(detected_at)) #>> '{}' AS "firstSeen",
             to_json(max(detected_at)) #>> '{}' AS "lastSeen",
             (array_agg(before ORDER BY detected_at DESC, id DESC))[1] AS before,
             (array_agg(after ORDER BY detected_at DESC, id DESC))[1] AS after,
             (array_agg(diff ORDER BY detected_at DESC, id DESC))[1] AS diff,
             bool_and(acknowledged_at IS NOT NULL) AS seen,
             max(acknowledged_by_name) AS "seenBy",
             to_json(max(acknowledged_at)) #>> '{}' AS "seenAt"
      FROM g
      GROUP BY site_id, site, category, field, severity, value_key
      ORDER BY array_position(ARRAY['critical','high','medium','low'], severity), max(detected_at) DESC
      LIMIT ${ROZ_CHANGE_LIMIT}
    `),
  ])
  const all = rowsOf<RozChangeRow>(changeRows).map((c) => ({
    ...c,
    before: cut(c.before),
    after: cut(c.after),
    diff: c.diff ? { lines: (c.diff.lines ?? []).slice(0, 8).map((l) => String(cut(l))), total: c.diff.total } : null,
  }))
  const counts: Record<string, number> = {}
  for (const c of all) if (!c.seen) counts[c.severity] = (counts[c.severity] ?? 0) + 1
  return {
    sites: rowsOf<RozSiteRow>(siteRows),
    changes: all.filter((c) => (f.includeLow || c.severity !== "low") && (f.includeSeen || !c.seen)),
    counts,
  }
}

export type RozHeatCell = { siteId: number; day: string; worst: string; changes: number }

/** Worst severity and change count per site per scan date, from `fromISO` (Melbourne date) on. */
export async function readRozHeat(db: Db, fromISO: string): Promise<RozHeatCell[]> {
  const rows = await db.execute(sql`
    SELECT r.site_id::int AS "siteId", r.scan_date::text AS day,
           (ARRAY['critical','high','medium','low'])[min(array_position(ARRAY['critical','high','medium','low'], ch.severity))] AS worst,
           count(*)::int AS changes
    FROM site_watch_changes ch
    JOIN site_watch_runs r ON r.id = ch.run_id
    WHERE r.scan_date >= ${fromISO}::date
    GROUP BY r.site_id, r.scan_date
  `)
  return rowsOf<RozHeatCell>(rows)
}

/**
 * Mark seen (Q416): every change in the group up to `upTo` (its last seen
 * when the page showed it) is stamped with who and when. A change detected
 * later joins the group unseen, so the group shows again. Returns the ids
 * stamped, for Undo.
 */
export async function markGroupSeen(
  db: Db,
  g: { siteId: number; category: string; field: string; severity: string; key: string; upTo: string },
  who: { email: string; name: string },
): Promise<number[]> {
  const result = await db.execute(sql`
    UPDATE site_watch_changes ch
    SET acknowledged_by = ${who.email}, acknowledged_by_name = ${who.name}, acknowledged_at = now()
    WHERE ch.site_id = ${g.siteId} AND ch.category = ${g.category} AND ch.field = ${g.field}
      AND ch.severity = ${g.severity} AND md5(${VALUE_KEY}) = ${g.key}
      AND ch.detected_at <= ${g.upTo}::timestamptz AND ch.acknowledged_at IS NULL
    RETURNING ch.id
  `)
  return rowsOf<{ id: number | string }>(result).map((r) => Number(r.id))
}

/** Undo of Mark seen: clears the stamp on these ids, only where this person stamped them. Returns how many. */
export async function undoSeen(db: Db, ids: readonly number[], email: string): Promise<number> {
  if (!ids.length) return 0
  const result = await db.execute(sql`
    UPDATE site_watch_changes
    SET acknowledged_by = NULL, acknowledged_by_name = NULL, acknowledged_at = NULL
    WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND acknowledged_by = ${email}
    RETURNING id
  `)
  return rowsOf(result).length
}

export type SitePatch = { enabled?: boolean; keyUrls?: string[]; pageLimit?: number; watchText?: boolean; watchVisual?: boolean }

/**
 * What Roz tracks on a site (Q415, Luke 15 Dec): the Tracked switch (a site
 * switched off keeps its history and is not queued), key pages (checked
 * every scan, and rated higher), the page limit and whether copy and look
 * are checked. Takes effect from the next scan. False when no such site.
 */
export async function updateSite(db: Db, id: number, patch: SitePatch): Promise<boolean> {
  const rows = await db
    .update(sites)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(sites.id, id))
    .returning({ id: sites.id })
  return rows.length > 0
}

/**
 * Key pages typed by a person: full addresses or paths, one per entry,
 * resolved against the site and kept only on its own host (www. or not).
 * Null when any entry is not such an address; at most 20.
 */
export function keyUrlsFor(baseUrl: string, entries: readonly string[]): string[] | null {
  const base = new URL(baseUrl)
  const host = (h: string) => h.toLowerCase().replace(/^www\./, "")
  const out: string[] = []
  for (const raw of entries.map((e) => e.trim()).filter(Boolean)) {
    let u: URL
    try {
      u = new URL(raw, base)
    } catch {
      return null
    }
    if ((u.protocol !== "http:" && u.protocol !== "https:") || host(u.host) !== host(base.host)) return null
    u.hash = ""
    if (!out.includes(u.toString())) out.push(u.toString())
  }
  return out.length <= 20 ? out : null
}

/**
 * Adds a site by hand for a client: any page address on the web, cut to its
 * origin and path like a client website (sites.ts). Labelled with the
 * client's name. Refuses a test client, a missing client and an address
 * already tracked (by any client).
 */
export async function addSite(
  db: Db,
  clientId: number,
  url: string,
): Promise<{ id: number } | { error: "bad_url" | "no_client" | "duplicate" }> {
  const [client] = await db
    .select({ id: schema.clients.id, name: schema.clients.mpClientName })
    .from(schema.clients)
    .where(and(eq(schema.clients.id, clientId), eq(schema.clients.isTestClient, false)))
  if (!client) return { error: "no_client" }
  const [site] = sitesFromClients([{ id: client.id, name: client.name, website: url }])
  if (!site) return { error: "bad_url" }
  const inserted = await db.insert(sites).values(site).onConflictDoNothing().returning({ id: sites.id })
  return inserted[0] ? { id: inserted[0].id } : { error: "duplicate" }
}

/** Clients a site can be added for: every non-test client, by name. */
export async function readRozClients(db: Db): Promise<{ id: number; name: string }[]> {
  const rows = await db
    .select({ id: schema.clients.id, name: schema.clients.mpClientName })
    .from(schema.clients)
    .where(eq(schema.clients.isTestClient, false))
    .orderBy(schema.clients.mpClientName)
  return rows.filter((r): r is { id: number; name: string } => !!r.name?.trim())
}
