/**
 * Wall screen creative (phase 2): ads in market. Pure: picks each live
 * client's most-seen ad of the last 7 days that has a cached preview image,
 * then the four clients with the most impressions. Impressions only, never
 * spend (D1).
 */
import type { ScreenCreative } from "@/lib/screen/types"

const SHOWN = 4

export type CreativeDeliveryRow = { platform: string; creativeKey: string; mbaNumber: string; impressions: number }

export function pickCreative(input: {
  delivery: readonly CreativeDeliveryRow[]
  /** Live campaigns by lower-case MBA number. */
  live: ReadonlyMap<string, { client: string; campaign: string }>
  /** `${platform}|${creativeKey}` with a cached preview image. */
  withPreview: ReadonlySet<string>
}): ScreenCreative[] {
  // One ad can deliver against more than one plan: it belongs to the one with the most impressions.
  const byAd = new Map<string, { platform: "meta" | "tiktok"; creativeKey: string; impressions: number; top: { mba: string; impressions: number } }>()
  for (const r of input.delivery) {
    if (r.platform !== "meta" && r.platform !== "tiktok") continue
    const mba = r.mbaNumber.trim().toLowerCase()
    const key = `${r.platform}|${r.creativeKey}`
    if (!input.live.has(mba) || !input.withPreview.has(key) || !(r.impressions > 0)) continue
    const cur = byAd.get(key) ?? { platform: r.platform, creativeKey: r.creativeKey, impressions: 0, top: { mba, impressions: 0 } }
    cur.impressions += r.impressions
    if (r.impressions > cur.top.impressions) cur.top = { mba, impressions: r.impressions }
    byAd.set(key, cur)
  }
  const byClient = new Map<string, ScreenCreative>()
  for (const ad of byAd.values()) {
    const plan = input.live.get(ad.top.mba)!
    const clientKey = plan.client.toLowerCase()
    const cur = byClient.get(clientKey)
    if (!cur || ad.impressions > cur.impressions) {
      byClient.set(clientKey, {
        client: plan.client,
        campaign: plan.campaign,
        platform: ad.platform,
        creativeKey: ad.creativeKey,
        impressions: Math.round(ad.impressions),
      })
    }
  }
  return [...byClient.values()]
    .sort((a, b) => b.impressions - a.impressions || a.client.localeCompare(b.client, "en-AU"))
    .slice(0, SHOWN)
}
