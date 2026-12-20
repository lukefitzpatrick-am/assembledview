/**
 * The reads behind Data quality > Connected clients (Luke 16 Dec 2026). Read only.
 *
 *   CONNECTED_SQL     Snowflake: 30 days of delivery per source, account key
 *                     and plan (the Sources read's rows, `deliveryRowsCtes`),
 *                     names marked "Not ours" left out. One bind: the ignored keys.
 *   ENTITY_LOOKUP_SQL Snowflake, one small query per source: Meta ad set,
 *                     TikTok, Pinterest and Reddit ad group id → ad account id,
 *                     CM360 placement → advertiser name. Each its own query so
 *                     a Fivetran schema or grant change only loses that
 *                     source's accounts.
 *   readLivePlanLines Postgres: published plan lines with a burst covering
 *                     yesterday, mapped to a source by `sourceForPlanLine`.
 *                     Test clients are left out.
 *   readAssignedAccounts Postgres: active client_platform_accounts rows (the
 *                     client assigned to each ad account, Luke 20 Dec).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { querySnowflake } from "@/lib/snowflake/query"
import { rowsOf } from "@/lib/xero/dbRows"

import { ENTITY_LOOKUP_SOURCES, sourceForPlanLine, type AssignedAccounts, type EntityAccounts, type EntityLookupSource, type LivePlanLine } from "./connectedClients"
import { deliveryRowsCtes, ignoredKeysSoon } from "./sourceArrival.server"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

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
    SELECT a.SRC,
           -- Search: the customer id. DV360: the campaign name, which is the advertiser name.
           IFF(a.SRC = 'dv360', a.CN, a.ACCT) AS ACCT,
           -- The ad set, ad group or placement the account lookups key on.
           IFF(a.SRC IN (${ENTITY_LOOKUP_SOURCES.map((s) => `'${s}'`).join(", ")}), a.EID, NULL) AS EID,
           lm.mba AS MBA,
           TO_VARCHAR(MAX(a.D), 'YYYY-MM-DD') AS LAST_DAY, COUNT(*) AS N, SUM(a.SP) AS SP
    FROM rows_all a
    LEFT JOIN line_mba lm ON lm.id = a.RID
    WHERE NOT a.IGN
    GROUP BY 1, 2, 3, 4
  `

const IN_BOUND_IDS = "IN (SELECT value::string FROM TABLE(FLATTEN(input => PARSE_JSON(?))))"

/** Newest value per id in a Fivetran history table, for the bound ids (lower case, trimmed, as the facts' ENTITY_ID). */
const newestBy = (table: string, id: string, value: string) => `
    SELECT LOWER(TRIM(CAST(${id} AS VARCHAR))) AS EID, CAST(MAX_BY(${value}, _FIVETRAN_SYNCED) AS VARCHAR) AS V
    FROM ASSEMBLEDVIEW.${table}
    WHERE LOWER(TRIM(CAST(${id} AS VARCHAR))) ${IN_BOUND_IDS}
    GROUP BY 1
  `

/**
 * One bind each: the EIDs as a JSON array. Social: the fact's ENTITY_ID is the
 * ad set (Meta) or ad group id. CM360: ENTITY_ID is the placement name, and a
 * name seen under more than one advertiser takes the newest day's.
 */
export const ENTITY_LOOKUP_SQL: Record<EntityLookupSource, string> = {
  meta: newestBy("FACEBOOK_ADS.AD_SET_HISTORY", "ID", "ACCOUNT_ID"),
  tiktok: newestBy("TIKTOK_ADS.ADGROUP_HISTORY", "ADGROUP_ID", "ADVERTISER_ID"),
  pinterest: newestBy("PINTEREST_ADS.AD_GROUP_HISTORY", "ID", "AD_ACCOUNT_ID"),
  reddit: newestBy("REDDIT_ADS.AD_GROUP", "ID", "ACCOUNT_ID"),
  cm360: `
    SELECT LOWER(TRIM(PLACEMENT)) AS EID, MAX_BY(TRIM(ADVERTISER), DATE) AS V
    FROM ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.CM_360_PACING
    WHERE DATE >= DATEADD(day, -60, CURRENT_DATE()) AND LOWER(TRIM(PLACEMENT)) ${IN_BOUND_IDS}
    GROUP BY 1
  `,
}

type Row = Record<string, unknown>

export async function readConnectedDelivery(): Promise<Row[]> {
  const ignored = await ignoredKeysSoon()
  return querySnowflake<Row>(CONNECTED_SQL, [JSON.stringify([...ignored])], { label: "dq-connected", timeoutMs: 40_000 })
}

/**
 * Every source's lookup at once, 10 s each. A failed one is logged and left
 * out, so only that source's rows lose their account; a source with no ids
 * reads nothing.
 */
export async function readEntityAccounts(
  idsBySource: Readonly<Record<EntityLookupSource, readonly string[]>>,
  query: (sql: string, binds: unknown[], options: { label: string; timeoutMs: number }) => Promise<Row[]> = querySnowflake,
): Promise<EntityAccounts> {
  const sources = ENTITY_LOOKUP_SOURCES.filter((s) => idsBySource[s].length)
  const reads = await Promise.allSettled(
    sources.map((s) => query(ENTITY_LOOKUP_SQL[s], [JSON.stringify(idsBySource[s])], { label: `dq-connected-${s}`, timeoutMs: 10_000 })),
  )
  const out: EntityAccounts = {}
  reads.forEach((r, i) => {
    const src = sources[i]!
    if (r.status === "rejected") {
      console.error(`[dataQuality] ${src} account lookup failed`, r.reason)
      return
    }
    const map = new Map<string, string>()
    for (const row of r.value) {
      const eid = String(row.EID ?? "").trim().toLowerCase()
      const v = String(row.V ?? "").trim()
      if (eid && v) map.set(eid, v)
    }
    out[src] = map
  })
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
      THEN (((b->>'${key}')::timestamptz) AT TIME ZONE '${BUSINESS_TZ}')::date::text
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

/** Active Platform accounts rows by platform and lower case account ref, with the client's name. */
export async function readAssignedAccounts(db: Pick<Db, "execute"> = getDb()): Promise<AssignedAccounts> {
  const rows = rowsOf<{ id: number | string; client_id: number | string; platform: string; account_ref: string; client_name: string | null }>(
    await db.execute(sql`
      SELECT a.id, a.client_id, a.platform, a.account_ref, coalesce(nullif(trim(c.mp_client_name), ''), 'Client ' || c.id) AS client_name
      FROM client_platform_accounts a
      JOIN clients c ON c.id = a.client_id
      WHERE a.active
    `),
  )
  const out: Record<string, Record<string, { id: number; clientId: number; clientName: string }>> = {}
  for (const r of rows) {
    const ref = String(r.account_ref ?? "").trim().toLowerCase()
    if (!ref) continue
    ;(out[r.platform] ??= {})[ref] = { id: Number(r.id), clientId: Number(r.client_id), clientName: String(r.client_name) }
  }
  return out
}
