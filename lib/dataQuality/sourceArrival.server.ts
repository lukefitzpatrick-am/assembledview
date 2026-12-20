/**
 * The Snowflake read behind Data quality > Sources. Read only. Two queries:
 *   DAILY_SQL  rows, matched rows, impressions and spend per source and day
 *              (14 days), plus live plan lines per source.
 *   SYNC_SQL   the newest sync stamp per source: row stamps, the Fivetran
 *              schema's LAST_ALTERED (moves on quiet days too) and the partner
 *              file ingest log.
 *
 * Time zones (checked 15 Dec 2026): PACING_FACT.MAX_FIVETRAN_SYNCED_AT holds a
 * UTC wall clock in a TIMESTAMP_TZ; SOCIAL and SEARCH hold UTC in NTZ;
 * RAW.PARTNER_FILE_INGEST_LOG.RECEIVED_AT is Graph's UTC time in NTZ. Every
 * stamp leaves here as Melbourne `YYYY-MM-DD HH24:MI` text, so the driver
 * never reinterprets it.
 *
 * Channel Factory and Vistar counts come from RAW.PARTNER_DELIVERY_DAILY, not
 * the fact: files reach the fact a day late, and the Channel Factory view drops
 * uncoded rows (C-685). Vistar rows resolve as VW_PACING_PARTNER_OOH does
 * (plan code in the contract number, else the active PARTNER_LINE_MAP row).
 *
 * A file's sync time is the first loaded file received today (so a second
 * file later in the day does not make it late), else the newest loaded file.
 */
import "server-only"

import { labelMapJoinSql, labelMapOneCteSql, resolvedLineIdSql } from "@/lib/pacing/admin/unmappedPlacements"
import { querySnowflake } from "@/lib/snowflake/query"

import { liveIgnoredKeys } from "./ignoredNames.server"
import { SOURCES, SOURCE_KEY_SQL, type SourceArrivalRead, type SourceKey } from "./sourceArrival"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

const ARRIVAL_WINDOW_DAYS = 14

const MELB = (expr: string) => `TO_VARCHAR(${expr}, 'YYYY-MM-DD HH24:MI')`

const PUBLISHED_CTE = `published AS (
      SELECT DISTINCT LOWER(TRIM(CAST(LINE_ITEM_ID AS VARCHAR))) AS id
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT
      WHERE LINE_ITEM_ID IS NOT NULL AND TRIM(CAST(LINE_ITEM_ID AS VARCHAR)) <> ''
    )`

/** Plan lines with a burst covering yesterday (Melbourne: the app session's zone). */
const LIVE_CTE = `live AS (
      SELECT DISTINCT LOWER(TRIM(CAST(s.LINE_ITEM_ID AS VARCHAR))) AS id
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT s,
           TABLE(FLATTEN(input => IFF(IS_ARRAY(s.BURSTS_JSON), s.BURSTS_JSON, PARSE_JSON('[]')))) b
      WHERE DATEADD(day, -1, CURRENT_DATE())
            BETWEEN TRY_TO_DATE(LEFT(TO_VARCHAR(b.value:startDate), 10))
                AND TRY_TO_DATE(LEFT(TO_VARCHAR(b.value:endDate), 10))
    )`

/**
 * `account`: the fact's account column (search only), or null for the facts
 * that carry none; with it the row also carries EID (the fact's ENTITY_ID, or
 * NULL where the fact has none) and CN (CAMPAIGN_NAME).
 */
function factRows(table: string, where = "", account?: string | null, entity = true): string {
  const eid = entity ? "NULLIF(LOWER(TRIM(CAST(f.ENTITY_ID AS VARCHAR))), '')" : "CAST(NULL AS VARCHAR)"
  const acct =
    account === undefined
      ? ""
      : `, ${account ?? "CAST(NULL AS VARCHAR)"} AS ACCT, ${eid} AS EID, NULLIF(TRIM(CAST(f.CAMPAIGN_NAME AS VARCHAR)), '') AS CN`
  return `
      SELECT f.CHANNEL, f.PLATFORM_LINE_ITEM_ID, f.LINE_ITEM_ID, CAST(f.DATE_DAY AS DATE) AS D,
             COALESCE(f.IMPRESSIONS, 0) AS IM, COALESCE(f.AMOUNT_SPENT, 0) AS SP${acct}
      FROM ${table} f
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -30, CURRENT_DATE())${where}`
}

/**
 * The WITH body shared by DAILY_SQL and CONNECTED_SQL, ending in `rows_all`
 * (SRC, D, IM, SP, RID, IGN): 30 days of the three pacing facts keyed by
 * source, plus the Vistar and Channel Factory partner rows. One bind (the
 * ignored keys). With `accounts`, rows also carry ACCT (search: the fact's
 * CUSTOMER_ID), EID (the fact's ENTITY_ID, lower case: the social ad set or
 * ad group id, the CM360 placement name; NULL on search, which has none) and
 * CN (CAMPAIGN_NAME: DV360's is the advertiser name); the partner rows carry
 * none. Without, the text is DAILY_SQL's as it was.
 */
export function deliveryRowsCtes(accounts = false): string {
  const acct = (expr: string | null) => (accounts ? expr : undefined)
  const NONE = "CAST(NULL AS VARCHAR)"
  const extra = (...cols: string[]) => (accounts ? `, ${cols.join(", ")}` : "")
  return `${labelMapOneCteSql()},
    ${PUBLISHED_CTE},
    ${LIVE_CTE},
    facts AS (${factRows("ASSEMBLEDVIEW.MART.PACING_FACT", "\n        AND f.CHANNEL NOT ILIKE 'Social%'", acct(null))}
      UNION ALL${factRows("ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT", "", acct(null))}
      UNION ALL${factRows("ASSEMBLEDVIEW.MART.SEARCH_PACING_FACT", "", acct("NULLIF(TRIM(CAST(f.CUSTOMER_ID AS VARCHAR)), '')"), false)}
    ),
    ignored AS (SELECT value::string AS K FROM TABLE(FLATTEN(input => PARSE_JSON(?)))),
    keyed AS (
      SELECT ${SOURCE_KEY_SQL} AS SRC, f.D, f.IM, f.SP,
             LOWER(TRIM(CAST(${resolvedLineIdSql("f", "m")} AS VARCHAR))) AS RID,
             i.K IS NOT NULL AS IGN${extra("f.ACCT", "f.EID", "f.CN")}
      FROM facts f
      ${labelMapJoinSql("f", "m")}
      LEFT JOIN ignored i ON i.K = f.CHANNEL || '|' || TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR))
    ),
    vistar_map AS (
      SELECT LOWER(TRIM(PARTNER_INSERTION_ORDER_ID)) AS io_key, MAX(NULLIF(TRIM(AV_LINE_ITEM_ID), '')) AS id
      FROM ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP
      WHERE SOURCE_SLUG = 'vistar' AND IS_ACTIVE AND NULLIF(TRIM(PARTNER_INSERTION_ORDER_ID), '') IS NOT NULL
      GROUP BY 1
    ),
    rows_all AS (
      SELECT SRC, D, IM, SP, RID, IGN${extra("ACCT", "EID", "CN")} FROM keyed WHERE SRC IS NOT NULL AND SRC NOT IN ('channel_factory', 'vistar')
      UNION ALL
      SELECT 'vistar', CAST(r.REPORT_DATE AS DATE), COALESCE(r.IMPRESSIONS, 0), COALESCE(r.AMOUNT_SPENT, 0),
             LOWER(TRIM(COALESCE(REGEXP_SUBSTR(r.AV_LINE_ITEM_ID, '[A-Za-z]{3,}[0-9]{3}P[VO][0-9]+', 1, 1, 'i'), vm.id))), FALSE${extra(NONE, NONE, NONE)}
      FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY r
      LEFT JOIN vistar_map vm ON vm.io_key = LOWER(TRIM(r.PARTNER_INSERTION_ORDER_ID))
      WHERE r.SOURCE IN ('Vistar', 'Vistar manual') AND CAST(r.REPORT_DATE AS DATE) >= DATEADD(day, -30, CURRENT_DATE())
      UNION ALL
      SELECT 'channel_factory', CAST(r.REPORT_DATE AS DATE), COALESCE(r.IMPRESSIONS, 0), 0,
             NULLIF(LOWER(TRIM(r.AV_LINE_ITEM_ID)), ''), FALSE${extra(NONE, NONE, NONE)}
      FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY r
      WHERE r.SOURCE = 'Channel Factory' AND CAST(r.REPORT_DATE AS DATE) >= DATEADD(day, -30, CURRENT_DATE())
    )`
}

export const DAILY_SQL = `
    WITH ${deliveryRowsCtes()}
    SELECT 'day' AS KIND, a.SRC, TO_VARCHAR(a.D, 'YYYY-MM-DD') AS D,
           -- Matched: on a published line, or nothing to match (Luke 15 Dec, C-690):
           -- a name marked "Not ours", or a row with no impressions and no spend
           -- (the unmatched names list leaves those out too).
           COUNT(*) AS N, COUNT_IF(p.id IS NOT NULL OR a.IGN OR (a.IM = 0 AND a.SP = 0)) AS MATCHED,
           SUM(a.IM) AS IM, SUM(a.SP) AS SP
    FROM rows_all a
    LEFT JOIN published p ON p.id = a.RID
    WHERE a.D BETWEEN DATEADD(day, -${ARRIVAL_WINDOW_DAYS}, CURRENT_DATE()) AND DATEADD(day, -1, CURRENT_DATE())
    GROUP BY a.SRC, a.D
    UNION ALL
    SELECT 'live', a.SRC, NULL, COUNT(DISTINCT a.RID), 0, 0, 0
    FROM rows_all a
    JOIN live l ON l.id = a.RID
    GROUP BY a.SRC
  `

/** Values are SOURCES' schemas and slugs (constants), so they are inlined. */
export const SYNC_SQL = `
    WITH stamps AS (
      SELECT ${SOURCE_KEY_SQL} AS SRC,
             CONVERT_TIMEZONE('UTC', '${BUSINESS_TZ}', MAX(f.MAX_FIVETRAN_SYNCED_AT)::timestamp_ntz) AS T
      FROM ASSEMBLEDVIEW.MART.PACING_FACT f
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -3, CURRENT_DATE()) AND f.CHANNEL NOT ILIKE 'Social%'
      GROUP BY 1
      UNION ALL
      SELECT ${SOURCE_KEY_SQL}, CONVERT_TIMEZONE('UTC', '${BUSINESS_TZ}', MAX(f.MAX_FIVETRAN_SYNCED_AT))
      FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT f
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -3, CURRENT_DATE())
      GROUP BY 1
      UNION ALL
      SELECT ${SOURCE_KEY_SQL}, CONVERT_TIMEZONE('UTC', '${BUSINESS_TZ}', MAX(f.MAX_FIVETRAN_SYNCED_AT))
      FROM ASSEMBLEDVIEW.MART.SEARCH_PACING_FACT f
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -3, CURRENT_DATE())
      GROUP BY 1
    )
    SELECT 'row' AS KIND, SRC, ${MELB("MAX(T)")} AS T, NULL AS NAME, NULL AS STATUS
    FROM stamps WHERE SRC IS NOT NULL AND SRC NOT IN ('channel_factory', 'vistar')
    GROUP BY SRC
    UNION ALL
    SELECT 'schema', TABLE_SCHEMA, ${MELB(`CONVERT_TIMEZONE('${BUSINESS_TZ}', MAX(LAST_ALTERED))::timestamp_ntz`)}, NULL, NULL
    FROM ASSEMBLEDVIEW.INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA IN (${SOURCES.filter((s) => s.schema).map((s) => `'${s.schema}'`).join(", ")})
    GROUP BY TABLE_SCHEMA
    UNION ALL
    SELECT 'file', SOURCE_SLUG,
           ${MELB("COALESCE(MIN(IFF(STATUS = 'loaded' AND R::date = CURRENT_DATE(), R, NULL)), MAX(IFF(STATUS = 'loaded', R, NULL)))")},
           MAX_BY(ATTACHMENT_NAME, R), MAX_BY(STATUS, R)
    FROM (SELECT SOURCE_SLUG, STATUS, ATTACHMENT_NAME,
                 CONVERT_TIMEZONE('UTC', '${BUSINESS_TZ}', RECEIVED_AT) AS R
          FROM ASSEMBLEDVIEW.RAW.PARTNER_FILE_INGEST_LOG
          WHERE SOURCE_SLUG IN (${SOURCES.filter((s) => s.ingestSlug).map((s) => `'${s.ingestSlug}'`).join(", ")})
            AND RECEIVED_AT >= DATEADD(day, -30, CURRENT_DATE()))
    GROUP BY SOURCE_SLUG
  `

type Row = Record<string, unknown>
const num = (v: unknown) => Number(v ?? 0) || 0
const str = (v: unknown) => (v == null ? null : String(v))
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b)

/** Folds the two reads into one entry per source, in SOURCES order. Pure; exported for tests. */
export function foldArrival(daily: Row[], sync: Row[]): SourceArrivalRead[] {
  const byKey = new Map<SourceKey, SourceArrivalRead>(
    SOURCES.map((s) => [s.key, { key: s.key, days: [], syncedAt: null, liveLines: 0, lastFile: null }]),
  )
  for (const r of daily) {
    const entry = byKey.get(String(r.SRC) as SourceKey)
    if (!entry) continue
    if (r.KIND === "live") entry.liveLines = num(r.N)
    else entry.days.push({ date: String(r.D), rows: num(r.N), matchedRows: num(r.MATCHED), impressions: num(r.IM), spend: num(r.SP) })
  }
  for (const r of sync) {
    const t = str(r.T)
    const def = SOURCES.find((s) =>
      r.KIND === "row" ? s.key === r.SRC : r.KIND === "schema" ? s.schema === r.SRC : s.ingestSlug === r.SRC,
    )
    const entry = def && byKey.get(def.key)
    if (!entry) continue
    entry.syncedAt = later(entry.syncedAt, t)
    if (r.KIND === "file") entry.lastFile = { name: String(r.NAME ?? ""), status: String(r.STATUS ?? "") }
  }
  for (const e of byKey.values()) e.days.sort((a, b) => a.date.localeCompare(b.date))
  return [...byKey.values()]
}

/** The ignored keys for the one bind. A failed or slow (5 s) read only counts those names as unmatched again. */
export async function ignoredKeysSoon(): Promise<Set<string>> {
  return Promise.race([
    liveIgnoredKeys(),
    new Promise<Set<string>>((resolve) => setTimeout(() => resolve(new Set()), 5_000).unref?.()),
  ]).catch((err) => {
    console.error("[dataQuality] ignored names read failed", err)
    return new Set<string>()
  })
}

/** One bind: the ignored names' keys (`channel|platform id`) as a JSON array. */
export async function readSourceArrival(): Promise<SourceArrivalRead[]> {
  const ignored = await ignoredKeysSoon()
  const [daily, sync] = await Promise.all([
    querySnowflake<Row>(DAILY_SQL, [JSON.stringify([...ignored])], { label: "dq-sources-daily", timeoutMs: 60_000 }),
    querySnowflake<Row>(SYNC_SQL, [], { label: "dq-sources-sync", timeoutMs: 60_000 }),
  ])
  return foldArrival(daily, sync)
}
