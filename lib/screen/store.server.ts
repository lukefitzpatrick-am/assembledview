/**
 * Wall screen store (migration 0155): snapshots and device links. Callers
 * check the wall_screen switch first; it can't be on before the marker.
 */
import "server-only"

import { and, desc, eq, isNull, lt, sql } from "drizzle-orm"

import { getDb, schema, type Db } from "@/db"
import { getMelbourneTodayISO, getMelbourneYesterdayISO } from "@/lib/dates/melbourne"
import { SCREEN_NEWS_FEEDS } from "@/lib/config/endpoints"
import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { chooseNews, newsIsDue } from "@/lib/screen/news"
import { fetchScreenNews } from "@/lib/screen/newsFetch.server"
import { screenLinkState, type ScreenLinkRow } from "@/lib/screen/linkState"
import { screenLinkToken, verifyScreenLinkToken } from "@/lib/screen/linkToken"
import { summariseOptimisations, type OptimisationDayRow } from "@/lib/screen/optimisations"
import { resultsAreDue } from "@/lib/screen/results"
import { computeScreenResults } from "@/lib/screen/results.server"
import { computeScreenCreative } from "@/lib/screen/creative.server"
import { computeScreenCampaignResults } from "@/lib/screen/campaignResults.server"
import { readLivePublishers, readOptimisationDays, readScreenCampaigns, readScreenPacing } from "@/lib/screen/sources.server"
import { assertNoMoney, type ScreenSnapshot } from "@/lib/screen/types"

export { screenLinkState, type ScreenLinkRow }
import { signingKeyForSync } from "@/lib/security/signingSecretNode"

/** Snapshots older than this are deleted on each build; the newest always stays. */
const SNAPSHOT_KEEP_MS = 2 * 24 * 60 * 60 * 1000
/** last_seen_at is written at most this often per link. */
const LAST_SEEN_EVERY_MS = 5 * 60 * 1000

async function insertSnapshot(db: Db, snapshot: ScreenSnapshot, durationMs: number): Promise<number> {
  const [row] = await db
    .insert(schema.screenSnapshots)
    .values({ payload: snapshot, durationMs })
    .returning({ id: schema.screenSnapshots.id })
  return row!.id
}

/**
 * Builds and stores the snapshot. The quick parts are stored first, carrying
 * the stored results and creative, so a slow daily pass can never leave the
 * screen stale. Then, when `dailyPass` is allowed and nothing is stored for
 * yesterday, results and creative are worked out and a second snapshot is
 * stored with them.
 */
export async function buildAndStoreSnapshot(
  db: Db = getDb(),
  now: Date = new Date(),
  opts: { dailyPass?: boolean; refreshNews?: boolean } = {},
) {
  const started = Date.now()
  const today = getMelbourneTodayISO(now)
  // News is read about hourly; the stored copy rides along in between (D5).
  const previous = await latestSnapshot(db)
  const stored = previous?.news ?? null
  const [campaigns, livePublishers, pacing, fetched, optimisationDays] = await Promise.all([
    readScreenCampaigns(db, today),
    readLivePublishers(db, today),
    readScreenPacing(db, today),
    opts.refreshNews || newsIsDue(stored, now) ? fetchScreenNews(fetch, now) : Promise.resolve(null),
    readOptimisationDays(db, today),
  ])
  const news = chooseNews({ stored, now, fetched, sourceOrder: SCREEN_NEWS_FEEDS.map((f) => f.source) })
  const optimisations = optimisationDays ? summariseOptimisations(optimisationDays, today) : null
  const base = { today, builtAt: now.toISOString(), campaigns, livePublishers, pacing, news, optimisations }
  let results = previous?.results ?? null
  let creative = previous?.creative ?? null
  let campaignResults = previous?.campaignResults ?? null
  let snapshot = buildScreenSnapshot({ ...base, results, campaignResults, creative })
  let rowId = await insertSnapshot(db, snapshot, Date.now() - started)

  // ROAS lifts and ads in market: once a day, then they ride along (Snowflake reads).
  const yesterday = getMelbourneYesterdayISO(now)
  const resultsDue = opts.dailyPass === true && resultsAreDue(results, yesterday)
  const creativeDue = opts.dailyPass === true && resultsAreDue(creative, yesterday)
  const campaignResultsDue = opts.dailyPass === true && resultsAreDue(campaignResults, yesterday)
  if (resultsDue || creativeDue || campaignResultsDue) {
    if (resultsDue) {
      const pass = await computeScreenResults(campaigns, yesterday, Date.now()).catch((err: unknown) => {
        console.error("[screen] results failed", err)
        return null
      })
      if (pass?.complete) results = pass.results
    }
    if (creativeDue) {
      const picked = await computeScreenCreative(db, campaigns, today, yesterday).catch((err: unknown) => {
        console.error("[screen] creative failed", err)
        return null
      })
      if (picked) creative = picked
    }
    if (campaignResultsDue) {
      const worked = await computeScreenCampaignResults(db, campaigns, today, yesterday).catch((err: unknown) => {
        console.error("[screen] campaign results failed", err)
        return null
      })
      if (worked) campaignResults = worked
    }
    snapshot = buildScreenSnapshot({ ...base, results, campaignResults, creative })
    rowId = await insertSnapshot(db, snapshot, Date.now() - started)
  }
  const durationMs = Date.now() - started
  const row = { id: rowId }
  const cutoff = new Date(now.getTime() - SNAPSHOT_KEEP_MS).toISOString()
  await db
    .delete(schema.screenSnapshots)
    .where(and(lt(schema.screenSnapshots.builtAt, cutoff), sql`${schema.screenSnapshots.id} <> ${row.id}`))
  return {
    snapshotId: row.id,
    durationMs,
    live: snapshot.live.campaigns,
    upcoming: snapshot.upcoming.campaigns,
    publishers: snapshot.publishers.count,
    pacing: snapshot.pacing != null,
    news: snapshot.news?.items.length ?? 0,
    optimisations: snapshot.optimisations?.last7Days ?? null,
    results: snapshot.results?.items.length ?? null,
    campaignResults: snapshot.campaignResults?.items.length ?? null,
    creative: snapshot.creative?.items.length ?? null,
  }
}

/** The newest snapshot, or null when none is stored. Re-checked for money (D1). */
export async function latestSnapshot(db: Db = getDb()): Promise<ScreenSnapshot | null> {
  const [row] = await db
    .select({ payload: schema.screenSnapshots.payload })
    .from(schema.screenSnapshots)
    .orderBy(desc(schema.screenSnapshots.builtAt))
    .limit(1)
  if (!row) return null
  assertNoMoney(row.payload)
  return row.payload as ScreenSnapshot
}

function linkKey(): string | null {
  return signingKeyForSync("wall-screen")
}

/** The link's path, or null when no signing key is set. */
export function screenLinkPath(id: number): string | null {
  const key = linkKey()
  return key ? `/screen/${screenLinkToken(id, key)}` : null
}

export async function listScreenLinks(db: Db = getDb()): Promise<ScreenLinkRow[]> {
  return db.select().from(schema.screenLinks).orderBy(desc(schema.screenLinks.createdAt))
}

export async function createScreenLink(
  input: { label: string; createdBy: string; expiresAt: string | null },
  db: Db = getDb(),
): Promise<ScreenLinkRow> {
  const [row] = await db
    .insert(schema.screenLinks)
    .values({ label: input.label, createdBy: input.createdBy, expiresAt: input.expiresAt })
    .returning()
  return row!
}

/** Revokes an active link. False when there is no such link or it is already revoked. */
export async function revokeScreenLink(id: number, revokedBy: string, db: Db = getDb()): Promise<boolean> {
  const rows = await db
    .update(schema.screenLinks)
    .set({ revokedAt: new Date().toISOString(), revokedBy })
    .where(and(eq(schema.screenLinks.id, id), isNull(schema.screenLinks.revokedAt)))
    .returning({ id: schema.screenLinks.id })
  return rows.length > 0
}

/**
 * The active link a token names, or null (bad token, no key, unknown,
 * revoked or expired). Touches last_seen_at at most every five minutes.
 */
export async function resolveScreenLink(token: string, db: Db = getDb(), now: Date = new Date()): Promise<ScreenLinkRow | null> {
  const id = verifyScreenLinkToken(token, linkKey())
  if (id == null) return null
  const [link] = await db.select().from(schema.screenLinks).where(eq(schema.screenLinks.id, id)).limit(1)
  if (!link || screenLinkState(link, now) !== "active") return null
  if (!link.lastSeenAt || now.getTime() - Date.parse(link.lastSeenAt) > LAST_SEEN_EVERY_MS) {
    await db
      .update(schema.screenLinks)
      .set({ lastSeenAt: now.toISOString() })
      .where(eq(schema.screenLinks.id, id))
      .catch((err: unknown) => console.warn("[screen] last_seen_at not written", err))
  }
  return link
}

/**
 * Writes imported optimisation days (D4, 0156). A day, platform and account
 * already stored is replaced. One statement, so a file lands whole or not at all.
 */
export async function importOptimisationDays(rows: readonly OptimisationDayRow[], importedBy: string, db: Db = getDb()): Promise<number> {
  const now = new Date().toISOString()
  const written = await db
    .insert(schema.screenOptimisationDays)
    .values(
      rows.map((r) => ({
        day: r.day,
        platform: r.platform,
        accountId: r.accountId,
        accountName: r.accountName,
        humanChanges: r.humanChanges,
        source: "connector_import",
        importedAt: now,
        importedBy,
      })),
    )
    .onConflictDoUpdate({
      target: [schema.screenOptimisationDays.day, schema.screenOptimisationDays.platform, schema.screenOptimisationDays.accountId],
      set: {
        accountName: sql`excluded.account_name`,
        humanChanges: sql`excluded.human_changes`,
        source: sql`excluded.source`,
        importedAt: sql`excluded.imported_at`,
        importedBy: sql`excluded.imported_by`,
      },
    })
    .returning({ day: schema.screenOptimisationDays.day })
  return written.length
}
