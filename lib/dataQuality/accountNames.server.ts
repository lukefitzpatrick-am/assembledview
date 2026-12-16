/**
 * Ad account names for Data quality > Sources and Connected clients (Luke 15
 * and 16 Dec: show the account name, not its id). Read from the Fivetran
 * account tables, newest row per id. Google Ads and Microsoft Ads ids are the
 * search fact's CUSTOMER_ID as digits (Microsoft's is the Bing account id);
 * Meta ids are the ad account id without "act_"; TikTok the advertiser id,
 * Pinterest the ad account id (ADVERTISER_HISTORY), Reddit the ad account id
 * (BUSINESS_ACCOUNT, a2_...).
 */
import "server-only"

import type { UnmappedPlacementQueryFn } from "@/lib/pacing/admin/unmappedPlacements"

// Same order as ACCOUNT_NAMES_SQL.
const PLATFORMS = ["google_ads", "meta", "microsoft_ads", "tiktok", "pinterest", "reddit"] as const
export type NamedPlatform = (typeof PLATFORMS)[number]

export type AccountNames = Record<NamedPlatform, Record<string, string>>

const newest = (src: NamedPlatform, table: string) =>
  `SELECT '${src}' AS SRC, CAST(ID AS VARCHAR) AS ID, MAX_BY(NAME, _FIVETRAN_SYNCED) AS NAME
  FROM ASSEMBLEDVIEW.${table} GROUP BY ID`

// One read per platform: a missing or ungranted table on one platform keeps the others' names.
export const ACCOUNT_NAMES_SQL = [
  `SELECT 'google_ads' AS SRC, CAST(ID AS VARCHAR) AS ID, MAX_BY(DESCRIPTIVE_NAME, UPDATED_AT) AS NAME
  FROM ASSEMBLEDVIEW.GOOGLE_ADS.ACCOUNT_HISTORY GROUP BY ID`,
  newest("meta", "FACEBOOK_ADS.ACCOUNT_HISTORY"),
  newest("microsoft_ads", "BINGADS.ACCOUNT_HISTORY"),
  newest("tiktok", "TIKTOK_ADS.ADVERTISER"),
  // Pinterest's ad account table is ADVERTISER_HISTORY; Reddit's ad account (a2_ id) is BUSINESS_ACCOUNT (Luke's check, 16 Dec).
  `SELECT 'pinterest' AS SRC, CAST(ID AS VARCHAR) AS ID, MAX_BY(NAME, UPDATED_TIME) AS NAME
  FROM ASSEMBLEDVIEW.PINTEREST_ADS.ADVERTISER_HISTORY GROUP BY ID`,
  newest("reddit", "REDDIT_ADS.BUSINESS_ACCOUNT"),
] as const

const isPlatform = (v: unknown): v is NamedPlatform => (PLATFORMS as readonly unknown[]).includes(v)

export function accountNamesFromRows(rows: readonly Record<string, unknown>[]): AccountNames {
  const out = Object.fromEntries(PLATFORMS.map((p) => [p, {}])) as AccountNames
  for (const r of rows) {
    const id = String(r.ID ?? "").trim()
    const name = String(r.NAME ?? "").trim()
    if (isPlatform(r.SRC) && id && name) out[r.SRC][id] = name
  }
  return out
}

/** A failed read only loses that platform's names: the page falls back to the ids. */
export async function readAccountNames(
  query: UnmappedPlacementQueryFn,
  only: readonly NamedPlatform[] = PLATFORMS,
): Promise<AccountNames> {
  // Read only what the page shows: each failed read counts towards the shared Snowflake circuit breaker.
  const sqls = ACCOUNT_NAMES_SQL.filter((_, i) => only.includes(PLATFORMS[i]))
  const reads = await Promise.allSettled(sqls.map((sql) => query(sql, [], { label: "dq-account-names" })))
  for (const r of reads) if (r.status === "rejected") console.error("[dataQuality] account names read failed", r.reason)
  return accountNamesFromRows(reads.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))
}
