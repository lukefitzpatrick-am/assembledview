/**
 * The rename sheets' warehouse read (phase 4). One query per source: delivery
 * in the last 30 days linked to a published line by an active label map row,
 * joined to the Fivetran item it came from, for the item's real id and name.
 *
 * - Google Ads (Search, Shopping): ad group by id (AD_GROUP_HISTORY, active
 *   row), customer id from the pacing fact. Performance Max reads asset group
 *   names, which this upload can't rename, so PMax is left out.
 * - Meta: ad set by id (AD_SET_HISTORY, newest row), campaign name from the fact.
 * - CM360: placements by name (pacing keys CM360 by name, Q477).
 * - DV360: line items by name within the advertiser (pacing keys DV360 by an
 *   md5 of advertiser, insertion order and line item names).
 */
import "server-only"

import { roundMoney2 } from "@/lib/money/cents"
import { labelMapJoinSql, labelMapOneCteSql, type UnmappedPlacementQueryFn } from "@/lib/pacing/admin/unmappedPlacements"

import { readAccountNames } from "./accountNames.server"
import { googleCustomerId, nameWithLineId, unsafeNewName, type RenameItem, type RenameSource } from "./renameSheets"
import { utcDateISO } from "@/lib/dates/civil"

const RENAME_WINDOW_DAYS = 30

type SourceSql = { fact: string; where: string; name: string; account: string; items: string; on: string }

const ENTITY_NAME = "COALESCE(NULLIF(TRIM(CAST(f.ENTITY_NAME AS VARCHAR)), ''), NULLIF(TRIM(CAST(f.LINE_ITEM_NAME AS VARCHAR)), ''))"

const SOURCE_SQL: Record<RenameSource, SourceSql> = {
  google_ads: {
    fact: "ASSEMBLEDVIEW.MART.SEARCH_PACING_FACT",
    where: "f.CHANNEL IN ('Search - Google Ads', 'Shopping - Google Ads')",
    name: "TRIM(CAST(f.LINE_ITEM_NAME AS VARCHAR))",
    account: "NULLIF(TRIM(CAST(f.CUSTOMER_ID AS VARCHAR)), '')",
    // The account is the fact's customer id (h.ACCT), set when the rows are folded.
    items: `SELECT CAST(ID AS VARCHAR) AS ID, NAME, CAST(CAMPAIGN_ID AS VARCHAR) AS CAMPAIGN_ID, CAMPAIGN_NAME,
        CAST(NULL AS VARCHAR) AS SITE_ID, CAST(NULL AS VARCHAR) AS SITE_NAME, CAST(NULL AS VARCHAR) AS GROUP_ID, CAST(NULL AS VARCHAR) AS GROUP_NAME
      FROM ASSEMBLEDVIEW.GOOGLE_ADS.AD_GROUP_HISTORY WHERE _FIVETRAN_ACTIVE`,
    on: "p.ID = h.PID",
  },
  meta: {
    fact: "ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT",
    where: "f.CHANNEL = 'Social - Meta'",
    name: ENTITY_NAME,
    account: "CAST(NULL AS VARCHAR)",
    items: `SELECT CAST(ID AS VARCHAR) AS ID, NAME, CAST(CAMPAIGN_ID AS VARCHAR) AS CAMPAIGN_ID, CAST(NULL AS VARCHAR) AS CAMPAIGN_NAME,
        CAST(NULL AS VARCHAR) AS SITE_ID, CAST(NULL AS VARCHAR) AS SITE_NAME,
        CAST(ACCOUNT_ID AS VARCHAR) AS GROUP_ID, 'Ad account ' || CAST(ACCOUNT_ID AS VARCHAR) AS GROUP_NAME
      FROM ASSEMBLEDVIEW.FACEBOOK_ADS.AD_SET_HISTORY
      QUALIFY ROW_NUMBER() OVER (PARTITION BY ID ORDER BY UPDATED_TIME DESC NULLS LAST) = 1`,
    on: "p.ID = h.PID",
  },
  cm360: {
    fact: "ASSEMBLEDVIEW.MART.PACING_FACT",
    where: "f.CHANNEL = 'Ad Serving - CM360'",
    name: ENTITY_NAME,
    account: "CAST(NULL AS VARCHAR)",
    items: `SELECT CAST(pl.ID AS VARCHAR) AS ID, pl.NAME, CAST(pl.CAMPAIGN_ID AS VARCHAR) AS CAMPAIGN_ID, c.NAME AS CAMPAIGN_NAME,
        CAST(pl.SITE_ID AS VARCHAR) AS SITE_ID, s.NAME AS SITE_NAME, CAST(pl.CAMPAIGN_ID AS VARCHAR) AS GROUP_ID, c.NAME AS GROUP_NAME
      FROM ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.PLACEMENT pl
      LEFT JOIN ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.SITE s ON s.ID = pl.SITE_ID
      LEFT JOIN ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.CAMPAIGN c ON c.ID = pl.CAMPAIGN_ID
      QUALIFY ROW_NUMBER() OVER (PARTITION BY pl.ID ORDER BY pl._FIVETRAN_SYNCED DESC NULLS LAST) = 1`,
    // Placement names repeat across clients: the fact's campaign name (the CM360 campaign) narrows it.
    on: "LOWER(TRIM(p.NAME)) = h.PID AND (h.CN IS NULL OR LOWER(TRIM(p.CAMPAIGN_NAME)) = LOWER(TRIM(h.CN)))",
  },
  dv360: {
    fact: "ASSEMBLEDVIEW.MART.PACING_FACT",
    // DV360 keys are md5 (FX1); Taboola shares the programmatic channels with numeric keys.
    where: "f.CHANNEL ILIKE 'Programmatic%' AND RLIKE(TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)), '^[0-9a-fA-F]{32}$')",
    name: ENTITY_NAME,
    account: "CAST(NULL AS VARCHAR)",
    items: `SELECT CAST(li.ID AS VARCHAR) AS ID, li.DISPLAY_NAME AS NAME, CAST(li.INSERTION_ORDER_ID AS VARCHAR) AS CAMPAIGN_ID,
        a.DISPLAY_NAME AS CAMPAIGN_NAME, CAST(NULL AS VARCHAR) AS SITE_ID, CAST(NULL AS VARCHAR) AS SITE_NAME,
        CAST(li.ADVERTISER_ID AS VARCHAR) AS GROUP_ID, a.DISPLAY_NAME AS GROUP_NAME
      FROM ASSEMBLEDVIEW.GOOGLE_DISPLAY_AND_VIDEO_360.LINE_ITEM li
      LEFT JOIN ASSEMBLEDVIEW.GOOGLE_DISPLAY_AND_VIDEO_360.ADVERTISER a ON a.ID = li.ADVERTISER_ID
      QUALIFY ROW_NUMBER() OVER (PARTITION BY li.ID ORDER BY li._FIVETRAN_SYNCED DESC NULLS LAST) = 1`,
    // The fact's campaign name is the advertiser (VW_PACING_DV360).
    on: "LOWER(TRIM(p.NAME)) = LOWER(TRIM(h.NM)) AND (h.CN IS NULL OR LOWER(TRIM(p.CAMPAIGN_NAME)) = LOWER(TRIM(h.CN)))",
  },
}

/** One bind: the window in days. */
export function buildRenameSql(source: RenameSource): string {
  const s = SOURCE_SQL[source]
  return `
    WITH ${labelMapOneCteSql()},
    h AS (
      SELECT
        TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)) AS PID,
        MAX_BY(${s.name}, f.DATE_DAY) AS NM,
        MAX_BY(TRIM(CAST(f.CAMPAIGN_NAME AS VARCHAR)), f.DATE_DAY) AS CN,
        MAX_BY(${s.account}, f.DATE_DAY) AS ACCT,
        MAX_BY(LOWER(TRIM(CAST(m.LINE_ITEM_ID AS VARCHAR))), f.DATE_DAY) AS LID,
        MAX(CAST(f.DATE_DAY AS DATE)) AS LAST_DATE,
        SUM(COALESCE(f.AMOUNT_SPENT, 0)) AS SPEND
      FROM ${s.fact} f
      ${labelMapJoinSql("f", "m")}
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -?, CURRENT_DATE())
        AND ${s.where}
        AND NULLIF(TRIM(CAST(m.LINE_ITEM_ID AS VARCHAR)), '') IS NOT NULL
      GROUP BY 1
    ),
    p AS (${s.items})
    SELECT h.PID, h.NM, h.CN, h.ACCT, h.LID, h.LAST_DATE, h.SPEND,
      p.ID AS TARGET_ID, p.NAME AS TARGET_NAME, p.CAMPAIGN_ID, COALESCE(p.CAMPAIGN_NAME, h.CN) AS CAMPAIGN_NAME, p.SITE_ID, p.SITE_NAME, p.GROUP_ID, p.GROUP_NAME
    FROM h
    LEFT JOIN p ON ${s.on}
    WHERE h.LID IN (
      SELECT LOWER(TRIM(CAST(s.LINE_ITEM_ID AS VARCHAR))) FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT s
      WHERE s.LINE_ITEM_ID IS NOT NULL
    )
    ORDER BY h.SPEND DESC, h.PID, p.ID
  `
}

const text = (v: unknown): string | null => {
  const s = String(v ?? "").trim()
  return s ? s : null
}

const isoDate = (v: unknown): string =>
  v instanceof Date ? utcDateISO(v) : String(v ?? "").slice(0, 10)

/** Rows to items: one per pacing key, its platform items under it; names that already end with the id drop out. */
export function renameItemsFromRows(rows: readonly Record<string, unknown>[]): RenameItem[] {
  const byPid = new Map<string, RenameItem & { done: boolean }>()
  for (const r of rows) {
    const pid = text(r.PID)
    const lineItemId = text(r.LID)
    if (!pid || !lineItemId) continue
    let item = byPid.get(pid)
    if (!item) {
      item = {
        platformEntityId: pid,
        name: text(r.NM) ?? pid,
        lineItemId,
        account: text(r.ACCT),
        lastDate: isoDate(r.LAST_DATE),
        spend: roundMoney2(Number(r.SPEND) || 0),
        targets: [],
        byHand: false,
        done: false,
      }
      byPid.set(pid, item)
    }
    const id = text(r.TARGET_ID)
    if (!id) continue
    const name = text(r.TARGET_NAME) ?? item.name
    const newName = nameWithLineId(name, lineItemId)
    // Renamed on the platform already: Fivetran's copy carries the id.
    if (!newName) {
      item.done = true
      continue
    }
    if (unsafeNewName(newName, lineItemId)) {
      item.byHand = true
      continue
    }
    const account = item.account
    item.targets.push({
      id,
      name,
      newName,
      campaignId: text(r.CAMPAIGN_ID),
      campaignName: text(r.CAMPAIGN_NAME),
      siteId: text(r.SITE_ID),
      siteName: text(r.SITE_NAME),
      // Google has no group column: its account is the fact's customer id.
      group: text(r.GROUP_ID) ?? account,
      groupName: text(r.GROUP_NAME) ?? (account ? `Account ${googleCustomerId(account)}` : null),
    })
  }
  return [...byPid.values()]
    .map(({ done, ...i }) => ({ ...i, byHand: i.byHand || (!done && i.targets.length === 0) }))
    .filter((i) => i.targets.length || i.byHand)
}

export async function readRenameItems(source: RenameSource, query: UnmappedPlacementQueryFn): Promise<RenameItem[]> {
  const named = source === "google_ads" || source === "meta"
  const [rows, names] = await Promise.all([
    query(buildRenameSql(source), [RENAME_WINDOW_DAYS], { label: `rename-sheet-${source}` }),
    named ? readAccountNames(query, [source]) : null,
  ])
  const items = renameItemsFromRows(rows)
  // Luke 15 Dec: the account's name, not its id, on the download buttons.
  const byId = names && named ? names[source] : {}
  for (const t of items.flatMap((i) => i.targets)) if (t.group && byId[t.group]) t.groupName = byId[t.group]
  return items
}
