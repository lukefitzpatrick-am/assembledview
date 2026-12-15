/**
 * Ad account names for Data quality > Sources (Luke 15 Dec: show the account
 * name, not its id). Read from the Fivetran account tables, newest row per id.
 * Google Ads ids are the customer id as digits (the search fact's
 * CUSTOMER_ID); Meta ids are the ad account id without "act_".
 */
import "server-only"

import type { UnmappedPlacementQueryFn } from "@/lib/pacing/admin/unmappedPlacements"

export type AccountNames = { google_ads: Record<string, string>; meta: Record<string, string> }

export const ACCOUNT_NAMES_SQL = `
  SELECT 'google_ads' AS SRC, CAST(ID AS VARCHAR) AS ID, MAX_BY(DESCRIPTIVE_NAME, UPDATED_AT) AS NAME
  FROM ASSEMBLEDVIEW.GOOGLE_ADS.ACCOUNT_HISTORY GROUP BY ID
  UNION ALL
  SELECT 'meta', CAST(ID AS VARCHAR), MAX_BY(NAME, _FIVETRAN_SYNCED)
  FROM ASSEMBLEDVIEW.FACEBOOK_ADS.ACCOUNT_HISTORY GROUP BY ID
`

export function accountNamesFromRows(rows: readonly Record<string, unknown>[]): AccountNames {
  const out: AccountNames = { google_ads: {}, meta: {} }
  for (const r of rows) {
    const src = r.SRC === "meta" ? "meta" : r.SRC === "google_ads" ? "google_ads" : null
    const id = String(r.ID ?? "").trim()
    const name = String(r.NAME ?? "").trim()
    if (src && id && name) out[src][id] = name
  }
  return out
}

/** A failed read only loses the names: the page falls back to the ids. */
export async function readAccountNames(query: UnmappedPlacementQueryFn): Promise<AccountNames> {
  try {
    return accountNamesFromRows(await query(ACCOUNT_NAMES_SQL, [], { label: "dq-account-names" }))
  } catch (err) {
    console.error("[dataQuality] account names read failed", err)
    return { google_ads: {}, meta: {} }
  }
}
