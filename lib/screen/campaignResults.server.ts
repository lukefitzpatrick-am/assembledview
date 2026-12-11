/**
 * Works out the wall screen campaign results once a day: the newest
 * all-clients live pacing portfolio (delivered against expected, the Pacing
 * figure) for the pick, then the campaign dashboard's delivery snapshot
 * (published version, campaign start to yesterday) for impressions, clicks
 * and video views. Budget and spend are read here to order and to pace, and
 * never leave this module (D1). A campaign that fails is skipped.
 */
import "server-only"

import { sql } from "drizzle-orm"

import type { Db } from "@/db"
import { loadDeliverySnapshot } from "@/lib/delivery/loadDeliverySnapshot"
import type { CampaignPacingRow } from "@/lib/pacing/portfolio/types"
import type { ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import { pickCampaignResultCandidates, toCampaignResult } from "@/lib/screen/campaignResults"
import { isMissingTable } from "@/lib/screen/sources.server"
import type { ScreenCampaignResults } from "@/lib/screen/types"
import { rowsOf } from "@/lib/xero/dbRows"

/** Same age limit as the pacing slide. */
const PORTFOLIO_MAX_AGE_DAYS = 3

async function readPortfolioRows(db: Pick<Db, "execute">, today: string): Promise<CampaignPacingRow[]> {
  try {
    const [row] = rowsOf<{ rows: unknown }>(
      await db.execute(sql`
        SELECT rows
        FROM pacing_portfolio_snapshots
        WHERE scope_key = 'all' AND live_only = true
          AND as_of_date >= (${today}::date - ${PORTFOLIO_MAX_AGE_DAYS}::int)
        ORDER BY as_of_date DESC
        LIMIT 1
      `),
    )
    return Array.isArray(row?.rows) ? (row.rows as CampaignPacingRow[]) : []
  } catch (err) {
    if (isMissingTable(err)) return []
    throw err
  }
}

export async function computeScreenCampaignResults(
  db: Pick<Db, "execute">,
  campaigns: readonly ScreenCampaignRow[],
  today: string,
  yesterday: string,
): Promise<ScreenCampaignResults> {
  const candidates = pickCampaignResultCandidates(campaigns, await readPortfolioRows(db, today), today)
  const items: ScreenCampaignResults["items"] = []
  for (const c of candidates) {
    try {
      const end = c.campaign.endDate && c.campaign.endDate < yesterday ? c.campaign.endDate : yesterday
      const snap = await loadDeliverySnapshot({
        mbaNumber: c.campaign.mbaNumber,
        startDate: c.campaign.startDate ?? undefined,
        endDate: end,
        // Same modelled CM360 delivery as the dashboard's programmatic section.
        modelProgrammaticSpend: true,
      })
      items.push(toCampaignResult(c, snap.planTotals))
    } catch (err) {
      console.warn("[screen] campaign results skipped a campaign", c.campaign.mbaNumber, err instanceof Error ? err.message : err)
    }
  }
  return { asOfDate: yesterday, items }
}
