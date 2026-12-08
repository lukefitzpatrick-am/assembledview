import type { PortfolioChannelSources } from "@/lib/pacing/portfolio/loadPortfolioChannelSources"

/** One platform level under a plan line: a platform campaign, then its ad sets or ad groups (Q157: no ad level yet). */
export type PlatformLevel = {
  id: string
  name: string
  spend: number
  impressions: number
  clicks: number
  results: number
  children?: PlatformLevel[]
}

type Metrics = { spend: number; impressions: number; clicks: number; results: number }

function level(id: string, name: string, m: Metrics, children?: PlatformLevel[]): PlatformLevel {
  return { id, name: name || id, spend: m.spend, impressions: m.impressions, clicks: m.clicks, results: m.results, ...(children ? { children } : {}) }
}

/**
 * The platform breakdown the search, social and programmatic composers
 * already carry, keyed by lower-case line id. No new warehouse read.
 * Ad serving and direct lines have none.
 */
export function platformLevelsByLine(sources: Pick<PortfolioChannelSources, "search" | "social" | "programmatic">): Map<string, PlatformLevel[]> {
  const out = new Map<string, PlatformLevel[]>()
  const put = (lineItemId: string, levels: PlatformLevel[]) => {
    if (levels.length > 0) out.set(lineItemId.trim().toLowerCase(), levels)
  }
  for (const row of sources.search) {
    const searchMetrics = (k: { spendToDateLineTotal: number; impressions: number; clicks: number; conversions: number }): Metrics => ({
      spend: k.spendToDateLineTotal,
      impressions: k.impressions,
      clicks: k.clicks,
      results: k.conversions,
    })
    put(
      row.lineItemId,
      (row.platformCampaigns ?? []).map((c) =>
        level(c.campaignId, c.campaignName, searchMetrics(c), c.adGroups.map((g) => level(g.platformLineItemId, g.lineItemName, searchMetrics(g)))),
      ),
    )
  }
  for (const row of sources.social) {
    put(
      row.lineItemId,
      (row.platformCampaigns ?? []).map((c) => level(c.campaignId, c.campaignName, c, c.adSets.map((s) => level(s.entityId, s.entityName, s)))),
    )
  }
  for (const row of sources.programmatic) {
    put(
      row.lineItemId,
      (row.platformCampaigns ?? []).map((c) => level(c.campaignId, c.campaignName, c, c.entities.map((e) => level(e.entityId, e.entityName, e)))),
    )
  }
  return out
}
