/**
 * Fixes and features store (0171). The twice-daily run writes through
 * `saveRun`; admins read with `listWorkStatus` and hide or reword one item
 * with `editItem`. Callers check `workStatusReady()` first.
 */
import "server-only"

import { desc, eq, inArray, sql } from "drizzle-orm"

import { getDb, schema, type Db } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { mergeItem, type IncomingItem } from "@/lib/workStatus/items"

export const WORK_STATUS_MARKER = "0171_work_status"

export function workStatusReady(): Promise<boolean> {
  return isMarkerApplied(WORK_STATUS_MARKER)
}

export type WorkStatusRow = typeof schema.workStatusItems.$inferSelect

/**
 * Upserts every item the run sent, in one transaction, and records the run.
 * Items the run left out are kept as they were. Returns the count and the
 * items that went Live with whoever raised them, for the bell (Q607).
 */
export async function saveRun(items: IncomingItem[], now: Date = new Date(), db: Db = getDb()) {
  const today = getMelbourneTodayISO(now)
  const nowIso = now.toISOString()
  const live = await db.transaction(async (tx) => {
    const keys = items.map((i) => i.key)
    const stored = keys.length
      ? await tx
          .select({
            key: schema.workStatusItems.key,
            step: schema.workStatusItems.step,
            liveOn: schema.workStatusItems.liveOn,
            hidden: schema.workStatusItems.hidden,
            titleOverride: schema.workStatusItems.titleOverride,
            nextStepOverride: schema.workStatusItems.nextStepOverride,
          })
          .from(schema.workStatusItems)
          .where(inArray(schema.workStatusItems.key, keys))
          .for("update")
      : []
    const byKey = new Map(stored.map((s) => [s.key, s]))
    const wentLive: Array<{ key: string; emails: string[] }> = []
    for (const item of items) {
      const row = mergeItem(item, byKey.get(item.key), today)
      if (row.wentLive) wentLive.push({ key: row.key, emails: row.raisedByEmails })
      const values = {
        kind: row.kind,
        title: row.title,
        summary: row.summary,
        area: row.area,
        step: row.step,
        waitingOn: row.waitingOn,
        onHold: row.onHold,
        raisedBy: row.raisedBy,
        raisedByEmails: row.raisedByEmails,
        raisedOn: row.raisedOn,
        nextStep: row.nextStep,
        clients: row.clients,
        reference: row.reference,
        history: row.history,
        liveOn: row.liveOn,
        hidden: row.hidden,
        titleOverride: row.titleOverride,
        nextStepOverride: row.nextStepOverride,
        updatedAt: nowIso,
        ...(row.stepChanged ? { changedAt: nowIso, editedBy: null } : {}),
      }
      await tx
        .insert(schema.workStatusItems)
        .values({ key: row.key, ...values, changedAt: nowIso })
        .onConflictDoUpdate({ target: schema.workStatusItems.key, set: values })
    }
    await tx.insert(schema.workStatusRuns).values({ ranAt: nowIso, itemCount: items.length, wentLive: wentLive.length })
    return wentLive
  })
  return { saved: items.length, wentLive: live }
}

/** Every item (the page filters), newest change first, and the last run. */
export async function listWorkStatus(db: Db = getDb()) {
  const [items, runs] = await Promise.all([
    db.select().from(schema.workStatusItems).orderBy(desc(schema.workStatusItems.changedAt)),
    db.select().from(schema.workStatusRuns).orderBy(desc(schema.workStatusRuns.ranAt)).limit(1),
  ])
  return { items, lastRun: runs[0] ?? null }
}

/** Live items for What's new (Q605): those that went live on or after `since`. Hidden ones stay out. */
export async function listLiveSince(since: string, db: Db = getDb()) {
  return db
    .select({
      key: schema.workStatusItems.key,
      title: sql<string>`coalesce(${schema.workStatusItems.titleOverride}, ${schema.workStatusItems.title})`,
      liveOn: schema.workStatusItems.liveOn,
    })
    .from(schema.workStatusItems)
    .where(sql`${schema.workStatusItems.step} = 5 AND ${schema.workStatusItems.liveOn} >= ${since} AND NOT ${schema.workStatusItems.hidden}`)
    .orderBy(desc(schema.workStatusItems.liveOn))
}

/** How many open, shown items are "In the next update" (the Help line, Q605). */
export async function countNextUpdate(db: Db = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.workStatusItems)
    .where(sql`${schema.workStatusItems.step} = 4 AND NOT ${schema.workStatusItems.hidden}`)
  return Number(row?.n ?? 0)
}

export type ItemEdit = { hidden?: boolean; titleOverride?: string | null; nextStepOverride?: string | null }

/** An admin's hide or rewording (Q600). Kept until the step changes. Returns the row, or null when the key is unknown. */
export async function editItem(key: string, edit: ItemEdit, editedBy: string, db: Db = getDb()) {
  const [row] = await db
    .update(schema.workStatusItems)
    .set({ ...edit, editedBy, updatedAt: new Date().toISOString() })
    .where(eq(schema.workStatusItems.key, key))
    .returning()
  return row ?? null
}
