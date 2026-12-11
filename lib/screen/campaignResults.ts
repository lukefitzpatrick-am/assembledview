/**
 * Wall screen campaign results (Luke, 11 Dec: option 1, "campaign details"):
 * the biggest live campaigns' delivery against expected to date, with
 * impressions, clicks, CTR and video views. Pure: the pick and the shape.
 * The figures come from the pacing portfolio and the campaign dashboard's
 * delivery snapshot; this module never sees a dollar it would pass on (D1).
 */
import type { ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import type { CampaignPacingRow } from "@/lib/pacing/portfolio/types"
import type { ScreenCampaignResult } from "@/lib/screen/types"

export const CAMPAIGN_RESULTS_SHOWN = 4

/** Paces that mean the campaign is reporting delivery. */
const REPORTING = new Set(["behind", "on_track", "ahead"])

type PortfolioRow = Pick<CampaignPacingRow, "mbaNumber" | "budget" | "spendPct" | "timePct" | "pace" | "ended">

export type CampaignResultCandidate = { campaign: ScreenCampaignRow; deliveredPct: number; timePct: number }

/**
 * The live campaigns to show: published and not a test client (the screen's
 * campaign list), reporting delivery in the newest portfolio, biggest plan
 * first. The plan size only orders the pick; it is never shown.
 */
export function pickCampaignResultCandidates(
  campaigns: readonly ScreenCampaignRow[],
  rows: readonly PortfolioRow[],
  today: string,
): CampaignResultCandidate[] {
  const byMba = new Map(rows.map((r) => [r.mbaNumber, r]))
  const picked: (CampaignResultCandidate & { rank: number })[] = []
  for (const c of campaigns) {
    if (!c.startDate || !c.endDate || c.startDate > today || c.endDate < today) continue
    const row = byMba.get(c.mbaNumber)
    if (!row || row.ended || !REPORTING.has(row.pace) || !Number.isFinite(row.spendPct)) continue
    picked.push({ campaign: c, deliveredPct: Math.round(row.spendPct), timePct: Math.round(row.timePct), rank: Number(row.budget) || 0 })
  }
  return picked
    .sort((a, b) => b.rank - a.rank || a.campaign.mbaNumber.localeCompare(b.campaign.mbaNumber))
    .slice(0, CAMPAIGN_RESULTS_SHOWN)
    .map(({ rank: _rank, ...rest }) => rest)
}

/** One slide card from a candidate and its delivery totals (counts only). */
export function toCampaignResult(
  c: CampaignResultCandidate,
  totals: { impressions: number; clicks: number; video3sViews: number },
): ScreenCampaignResult {
  const impressions = Math.round(totals.impressions) || 0
  const clicks = Math.round(totals.clicks) || 0
  return {
    client: c.campaign.clientName ?? "",
    campaign: c.campaign.campaignName ?? "",
    deliveredPct: c.deliveredPct,
    timePct: c.timePct,
    impressions,
    clicks,
    ctr: impressions > 0 ? clicks / impressions : null,
    videoViews: Math.round(totals.video3sViews) || 0,
  }
}
