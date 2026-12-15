/**
 * Client names for the Sources page's unmatched names (grouped by client,
 * Luke 15 Dec). A suggestion names a plan (lower case MBA) or a client stem
 * from the campaign prefix (upper case). Plans resolve through
 * media_plan_masters; a stem resolves only when it equals a client's
 * mbaidentifier. Anything else stays unnamed (the page shows the stem or
 * the account).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { rowsOf } from "@/lib/xero/dbRows"

/** key (as the suggestion gives it) → client name. */
export async function clientNamesFor(keys: readonly string[], db: Pick<Db, "execute"> = getDb()): Promise<Record<string, string>> {
  const wanted = [...new Set(keys.map((k) => k.trim().toLowerCase()).filter(Boolean))]
  if (!wanted.length) return {}
  // drizzle spreads a JS array into a value list, so the keys go in as one JSON value.
  const rows = rowsOf<{ k: string; name: string }>(
    await db.execute(sql`
      WITH w AS (SELECT jsonb_array_elements_text(${JSON.stringify(wanted)}::jsonb) AS k)
      SELECT w.k, c.mp_client_name AS name, 0 AS pri FROM w
      JOIN media_plan_masters m ON lower(m.mba_number) = w.k
      JOIN clients c ON c.id = m.client_id
      WHERE c.mp_client_name IS NOT NULL
      UNION
      SELECT w.k, c.mp_client_name, 1 FROM w
      JOIN clients c ON lower(trim(c.mbaidentifier)) = w.k
      WHERE c.mp_client_name IS NOT NULL
      ORDER BY 3, 2
    `),
  )
  const out: Record<string, string> = {}
  // A plan match wins over an identifier match; ties go A-Z so the label is stable.
  for (const r of rows) out[r.k] ??= r.name
  return out
}
