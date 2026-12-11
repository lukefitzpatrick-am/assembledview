/**
 * Picks the wall screen's ads in market once a day: last 7 days of
 * V_CREATIVE_PERFORMANCE_DAILY (Meta and TikTok) for live campaigns, kept to
 * ads with a cached preview image in creative_preview_cache. Impressions
 * only, never spend (D1). The image is served only through the device link
 * (`/api/screen/<link>/creative/<n>`), by position in the stored snapshot.
 */
import "server-only"

import { and, eq, inArray, isNotNull } from "drizzle-orm"

import { schema, type Db } from "@/db"
import { addDaysISO } from "@/lib/dates/civil"
import type { ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import { pickCreative, type CreativeDeliveryRow } from "@/lib/screen/creative"
import type { ScreenCreatives } from "@/lib/screen/types"
import { querySnowflake } from "@/lib/snowflake/query"
import { field, text } from "@/lib/webReport/rows"

const DELIVERY_SQL = `
SELECT platform, creative_key, LOWER(TRIM(mba_number)) AS mba_number, SUM(impressions) AS impressions
FROM ASSEMBLEDVIEW.MART.V_CREATIVE_PERFORMANCE_DAILY
WHERE platform IN ('meta', 'tiktok')
  AND date BETWEEN TO_DATE(?) AND TO_DATE(?)
  AND mba_number IS NOT NULL
GROUP BY platform, creative_key, LOWER(TRIM(mba_number))
`

export async function computeScreenCreative(
  db: Db,
  campaigns: readonly ScreenCampaignRow[],
  today: string,
  yesterday: string,
): Promise<ScreenCreatives> {
  const live = new Map<string, { client: string; campaign: string }>()
  for (const r of campaigns) {
    if (!r.startDate || !r.endDate || r.startDate > today || r.endDate < today) continue
    const client = (r.clientName ?? "").trim()
    if (client) live.set(r.mbaNumber.trim().toLowerCase(), { client, campaign: (r.campaignName ?? "").trim() })
  }
  if (live.size === 0) return { asOfDate: yesterday, items: [] }

  const raw = (await querySnowflake<Record<string, unknown>>(DELIVERY_SQL, [addDaysISO(yesterday, -6), yesterday], { label: "screen-creative" })) ?? []
  const delivery: CreativeDeliveryRow[] = []
  for (const row of raw) {
    const platform = text(field(row, "platform"))?.toLowerCase() ?? ""
    const creativeKey = text(field(row, "creative_key")) ?? ""
    const mbaNumber = text(field(row, "mba_number")) ?? ""
    const impressions = Number(field(row, "impressions"))
    if (creativeKey && mbaNumber && Number.isFinite(impressions)) delivery.push({ platform, creativeKey, mbaNumber, impressions })
  }
  const keys = [...new Set(delivery.filter((d) => live.has(d.mbaNumber.toLowerCase())).map((d) => d.creativeKey))]
  const withPreview = new Set<string>()
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await db
      .select({ platform: schema.creativePreviewCache.platform, creativeKey: schema.creativePreviewCache.creativeKey })
      .from(schema.creativePreviewCache)
      .where(and(inArray(schema.creativePreviewCache.creativeKey, keys.slice(i, i + 500)), isNotNull(schema.creativePreviewCache.blobPathname)))
    for (const r of rows) withPreview.add(`${r.platform}|${r.creativeKey}`)
  }
  return { asOfDate: yesterday, items: pickCreative({ delivery, live, withPreview }) }
}

/** The cached preview for one ad in the snapshot, or null. */
export async function readScreenCreativePreview(
  db: Db,
  platform: string,
  creativeKey: string,
): Promise<{ blobPathname: string; mimeType: string | null } | null> {
  const [row] = await db
    .select({ blobPathname: schema.creativePreviewCache.blobPathname, mimeType: schema.creativePreviewCache.mimeType })
    .from(schema.creativePreviewCache)
    .where(and(eq(schema.creativePreviewCache.platform, platform), eq(schema.creativePreviewCache.creativeKey, creativeKey)))
    .limit(1)
  return row?.blobPathname ? { blobPathname: row.blobPathname, mimeType: row.mimeType } : null
}
