/**
 * Pacing lines from the daily 8am build (migration 0142). One row per scope,
 * overwritten each build. A cache: any read or write failure (table not yet
 * applied included) is logged and the caller builds the lines live. A row is
 * served for at most `MAX_AGE_HOURS`, the composer cache's own life, so a
 * publish or a late warehouse load shows no later than it did before.
 */
import "server-only"

import { and, eq, gt, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { pacingLineSnapshots } from "@/db/schema"
import { withPgReadLimits } from "@/lib/data/pgReadLimits"
import { isMissingRelation } from "@/lib/db/pgError"
import type { PacingLine } from "./types"

const MAX_AGE_HOURS = 4

type Key = { scopeKey: string; asOfDate: string; countToDate: string }

function warn(action: string, err: unknown): void {
  if (isMissingRelation(err)) return // before 0142: build live, quietly
  console.warn(`[pacing/lines] line snapshot ${action} failed: ${err instanceof Error ? err.message : String(err)}`)
}

/** The stored lines when built for this view day and count-to day in the last 4 hours; else null. */
export async function readLineSnapshot(key: Key): Promise<{ lines: PacingLine[]; generatedAt: string } | null> {
  try {
    const [row] = await withPgReadLimits((db) =>
      db
        .select()
        .from(pacingLineSnapshots)
        .where(
          and(
            eq(pacingLineSnapshots.scopeKey, key.scopeKey),
            gt(pacingLineSnapshots.generatedAt, sql`now() - make_interval(hours => ${MAX_AGE_HOURS})`),
          ),
        )
        .limit(1),
    )
    if (!row || row.asOfDate !== key.asOfDate || row.countToDate !== key.countToDate) return null
    return Array.isArray(row.lines) ? { lines: row.lines as PacingLine[], generatedAt: row.generatedAt } : null
  } catch (err) {
    warn("read", err)
    return null
  }
}

/** Overwrites the scope's row. Never throws. */
export async function storeLineSnapshot(key: Key & { lines: PacingLine[] }): Promise<void> {
  const values = {
    asOfDate: key.asOfDate,
    countToDate: key.countToDate,
    lines: key.lines,
    lineCount: key.lines.length,
  }
  try {
    await getDb()
      .insert(pacingLineSnapshots)
      .values({ scopeKey: key.scopeKey, ...values })
      .onConflictDoUpdate({ target: pacingLineSnapshots.scopeKey, set: { ...values, generatedAt: sql`now()` } })
  } catch (err) {
    warn("write", err)
  }
}

/**
 * Empties the stored lines (a cache), so the next open builds live. Called
 * after a delivery reassignment, which also drops the composer caches.
 * Never throws.
 */
export async function clearLineSnapshots(): Promise<void> {
  try {
    await getDb().delete(pacingLineSnapshots)
  } catch (err) {
    warn("clear", err)
  }
}
