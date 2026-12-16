/**
 * The reads behind Data quality > Connected clients (Luke 16 Dec 2026). Read only.
 *
 *   CONNECTED_SQL     Snowflake: 30 days of delivery per source, account and
 *                     plan (the Sources read's rows, `deliveryRowsCtes`),
 *                     names marked "Not ours" left out. One bind: the ignored keys.
 *   META_ACCOUNTS_SQL Snowflake: Meta ad set id → ad account
 *                     (`FACEBOOK_ADS.AD_SET_HISTORY`, newest row). Its own query
 *                     so a Fivetran schema change only loses Meta's accounts.
 *   readLivePlanLines Postgres: published plan lines with a burst covering
 *                     yesterday, mapped to a source by `sourceForPlanLine`.
 *                     Test clients are left out.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { querySnowflake } from "@/lib/snowflake/query"
import { rowsOf } from "@/lib/xero/dbRows"

import { sourceForPlanLine, type LivePlanLine } from "./connectedClients"
import { deliveryRowsCtes, ignoredKeysSoon } from "./sourceArrival.server"

/** Lower case MBA of each published line id (one per id, so a row never counts twice). */
export const CONNECTED_SQL = `
    WITH ${deliveryRowsCtes(true)},
    line_mba AS (
      SELECT LOWER(TRIM(CAST(LINE_ITEM_ID AS VARCHAR))) AS id, MIN(LOWER(TRIM(CAST(MBA_NUMBER AS VARCHAR)))) AS mba
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT
      WHERE LINE_ITEM_ID IS NOT NULL AND TRIM(CAST(LINE_ITEM_ID AS VARCHAR)) <> ''
        AND NULLIF(TRIM(CAST(MBA_NUMBER AS VARCHAR)), '') IS NOT NULL
      GROUP BY 1
    )
    SELECT a.SRC, a.ACCT, IFF(a.SRC = 'meta', a.PID, NULL) AS PID, lm.mba AS MBA,
           TO_VARCHAR(MAX(a.D), 'YYYY-MM-DD') AS LAST_DAY, COUNT(*) AS N, SUM(a.SP) AS SP
    FROM rows_all a
    LEFT JOIN line_mba lm ON lm.id = a.RID
    WHERE NOT a.IGN
    GROUP BY 1, 2, 3, 4
  `

/** One bind: the ad set ids as a JSON array. */
export const META_ACCOUNTS_SQL = `
    SELECT CAST(ID AS VARCHAR) AS ID, CAST(ACCOUNT_ID AS VARCHAR) AS ACCOUNT_ID
    FROM ASSEMBLEDVIEW.FACEBOOK_ADS.AD_SET_HISTORY
    WHERE CAST(ID AS VARCHAR) IN (SELECT value::string FROM TABLE(FLATTEN(input => PARSE_JSON(?))))
    QUALIFY ROW_NUMBER() OVER (PARTITION BY ID ORDER BY UPDATED_TIME DESC NULLS LAST) = 1
  `

type Row = Record<string, unknown>

export async function readConnectedDelivery(): Promise<Row[]> {
  const ignored = await ignoredKeysSoon()
  return querySnowflake<Row>(CONNECTED_SQL, [JSON.stringify([...ignored])], { label: "dq-connected", timeoutMs: 40_000 })
}

/** Ad set id → ad account id. Throws on a failed read; the route falls back to no accounts. */
export async function readMetaAccounts(adSetIds: readonly string[]): Promise<Map<string, string>> {
  if (!adSetIds.length) return new Map()
  const rows = await querySnowflake<Row>(META_ACCOUNTS_SQL, [JSON.stringify(adSetIds)], { label: "dq-connected-meta", timeoutMs: 10_000 })
  const out = new Map<string, string>()
  for (const r of rows) {
    const id = String(r.ID ?? "").trim()
    const account = String(r.ACCOUNT_ID ?? "").trim()
    if (id && account) out.set(id, account)
  }
  return out
}

/**
 * Published plan lines live on `yesterday` (YYYY-MM-DD, Melbourne) on a
 * booked, approved or completed plan (the paced set; planned ones show under
 * Started but still Planned): a burst whose start and end days span it. Most
 * bursts are stored as UTC instants, so a full timestamp counts as its
 * Melbourne day (as upcomingStarts does); a plain date as is. Days compare as
 * ISO text behind a shape check, so one bad burst date never fails the read.
 * Lines on no mapped source are left out.
 */
/** A burst date as its Melbourne day text: a plain date as is, a full timestamp converted, anything else null (no match). */
function burstDay(key: "startDate" | "endDate") {
  return sql.raw(`(CASE
    WHEN b->>'${key}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN b->>'${key}'
    WHEN b->>'${key}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\\.[0-9]+)?)?(Z|[+-][0-9]{2}:?[0-9]{2})$'
      THEN (((b->>'${key}')::timestamptz) AT TIME ZONE 'Australia/Melbourne')::date::text
  END)`)
}

export async function readLivePlanLines(yesterday: string, db: Pick<Db, "execute"> = getDb()): Promise<LivePlanLine[]> {
  const rows = rowsOf<{
    channel: string
    platform: string | null
    publisher: string | null
    mba: string
    client_name: string | null
    line_item_id: string
  }>(
    await db.execute(sql`
      SELECT li.channel::text AS channel, li.platform, li.publisher, lower(m.mba_number) AS mba,
        c.mp_client_name AS client_name, li.line_item_id
      FROM media_plan_masters m
      JOIN media_plan_versions v ON v.id = m.published_version_id AND v.published_at IS NOT NULL
      JOIN line_items li ON li.version_id = v.id
      LEFT JOIN clients c ON c.id = m.client_id
      WHERE NOT coalesce(c.is_test_client, false)
        AND lower(trim(coalesce(m.campaign_status, ''))) IN ('booked', 'approved', 'completed')
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(li.bursts) = 'array' THEN li.bursts ELSE '[]'::jsonb END) b
          WHERE jsonb_typeof(b) = 'object'
            AND ${burstDay("startDate")} <= ${yesterday}
            AND ${burstDay("endDate")} >= ${yesterday}
        )
      ORDER BY m.mba_number, li.line_item_id
    `),
  )
  return rows.flatMap((r) => {
    const source = sourceForPlanLine(r.channel, r.platform, r.publisher)
    return source && r.mba && r.line_item_id ? [{ source, mba: r.mba, clientName: r.client_name, lineItemId: r.line_item_id }] : []
  })
}
