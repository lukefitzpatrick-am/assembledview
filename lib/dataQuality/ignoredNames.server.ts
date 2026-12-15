/**
 * "Not ours, ignore" (Q464): a platform name (channel and platform entity id)
 * hidden from Data quality > Sources and from the sweep's unmatched delivery
 * items, for good, with a reason. Restore sets `restored_at`; the row stays
 * as history. Table `data_source_ignored_names` (migration 0166).
 *
 * Before 0166 runs the reads return nothing and a write answers `no table`,
 * so the code is safe to ship first.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { sqlStateOf } from "@/lib/db/pgError"
import { rowsOf } from "@/lib/xero/dbRows"

type Exec = Pick<Db, "execute">

export type IgnoredName = {
  id: number
  channel: string
  platformEntityId: string
  name: string | null
  reason: string
  ignoredBy: string
  ignoredAt: string
  restoredBy: string | null
  restoredAt: string | null
}

/** The key the sweep and the Sources page match on. */
export const ignoredKey = (channel: string, platformEntityId: string) => `${channel}|${platformEntityId}`

const noTable = (err: unknown) => sqlStateOf(err) === "42P01"

/** Every ignore, live first then restored, newest first: the page's list and its history. */
export async function listIgnoredNames(db: Exec = getDb()): Promise<IgnoredName[]> {
  try {
    return rowsOf<IgnoredName>(
      await db.execute(sql`
        SELECT id::int AS "id", channel, platform_entity_id AS "platformEntityId", name, reason,
          ignored_by AS "ignoredBy", ignored_at::text AS "ignoredAt", restored_by AS "restoredBy", restored_at::text AS "restoredAt"
        FROM data_source_ignored_names
        ORDER BY restored_at IS NOT NULL, ignored_at DESC, id DESC
        LIMIT 500
      `),
    )
  } catch (err) {
    if (noTable(err)) return []
    throw err
  }
}

/**
 * Keys of names ignored now (not restored). Empty before 0166. Checks the table
 * first instead of catching 42P01, because the sweep calls this inside its
 * transaction and a failed statement would abort the whole sweep.
 */
export async function liveIgnoredKeys(db: Exec = getDb()): Promise<Set<string>> {
  const [has] = rowsOf<{ ok: boolean }>(await db.execute(sql`SELECT to_regclass('public.data_source_ignored_names') IS NOT NULL AS ok`))
  if (!has?.ok) return new Set()
  const rows = rowsOf<{ channel: string; platform_entity_id: string }>(
    await db.execute(sql`SELECT channel, platform_entity_id FROM data_source_ignored_names WHERE restored_at IS NULL`),
  )
  return new Set(rows.map((r) => ignoredKey(r.channel, r.platform_entity_id)))
}

/** The new row, or why there is none. */
export async function ignoreName(
  input: { channel: string; platformEntityId: string; name: string | null; reason: string },
  by: string,
  db: Exec = getDb(),
): Promise<IgnoredName | "already ignored" | "no table"> {
  try {
    const [row] = rowsOf<IgnoredName>(
      await db.execute(sql`
        INSERT INTO data_source_ignored_names (channel, platform_entity_id, name, reason, ignored_by)
        VALUES (${input.channel}, ${input.platformEntityId}, ${input.name}, ${input.reason}, ${by})
        ON CONFLICT (channel, platform_entity_id) WHERE restored_at IS NULL DO NOTHING
        RETURNING id::int AS "id", channel, platform_entity_id AS "platformEntityId", name, reason,
          ignored_by AS "ignoredBy", ignored_at::text AS "ignoredAt", restored_by AS "restoredBy", restored_at::text AS "restoredAt"
      `),
    )
    return row ?? "already ignored"
  } catch (err) {
    if (noTable(err)) return "no table"
    throw err
  }
}

/** Brings a name back. False when there is no live ignore with that id. */
export async function restoreIgnoredName(id: number, by: string, db: Exec = getDb()): Promise<boolean> {
  try {
    const rows = rowsOf(
      await db.execute(sql`
        UPDATE data_source_ignored_names SET restored_at = now(), restored_by = ${by}
        WHERE id = ${id} AND restored_at IS NULL RETURNING id
      `),
    )
    return rows.length > 0
  } catch (err) {
    if (noTable(err)) return false
    throw err
  }
}
