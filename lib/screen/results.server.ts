/**
 * Works out the wall screen results (option A, discovery section 7): for each
 * campaign whose client tracks purchase value with revenue shown, the
 * campaign report's ROAS for the 7 days to yesterday and the 7 before, from
 * the same loaders (delivery snapshot on the published version, CF5
 * conversions, conversionsByChannel). Only the ratios leave this module (D1).
 * Stops starting new campaigns after the time budget so the cron stays inside
 * its limit; a campaign that fails is skipped.
 */
import "server-only"

import { conversionsByChannel } from "@/lib/delivery/conversions/channelConversions"
import { loadConversionsForLines } from "@/lib/delivery/conversions/loadConversions"
import { loadDeliverySnapshot } from "@/lib/delivery/loadDeliverySnapshot"
import { readConversionConfigForMba } from "@/lib/clients/conversionSettingsRepo"
import type { ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import { pickResults, resultWindows } from "@/lib/screen/results"
import type { ScreenResults } from "@/lib/screen/types"

/** Time for the whole results pass inside the 300 second cron. */
const BUDGET_MS = 150_000

async function campaignRoas(mbaNumber: string, from: string, to: string): Promise<number | null> {
  const snap = await loadDeliverySnapshot({ mbaNumber, startDate: from, endDate: to, modelProgrammaticSpend: true })
  const loaded = await loadConversionsForLines({
    mbaNumber,
    lineItemIds: snap.channels.flatMap((ch) => ch.lines.map((line) => line.lineItemId)),
    startDate: from,
    endDate: to,
  })
  return conversionsByChannel(snap.channels, loaded)?.total.roas ?? null
}

export async function computeScreenResults(
  campaigns: readonly ScreenCampaignRow[],
  yesterday: string,
  startedAt: number = Date.now(),
): Promise<{ results: ScreenResults; complete: boolean }> {
  const candidates: { client: string; campaign: string; roas: number | null; roasBefore: number | null }[] = []
  for (const row of campaigns) {
    if (Date.now() - startedAt > BUDGET_MS) {
      // A cut-short pass is not stored as the day's answer; the next build tries again.
      console.warn("[screen] results stopped at the time budget")
      return { results: { asOfDate: yesterday, items: pickResults(candidates) }, complete: false }
    }
    const windows = resultWindows(yesterday, row.startDate, row.endDate)
    if (!windows) continue
    try {
      const config = await readConversionConfigForMba(row.mbaNumber)
      // Same gate as the report: ROAS needs value events and revenue shown.
      if (!config?.settings.enabled || !config.settings.showRevenue || !config.events.some((e) => e.includeValue)) continue
      const [roas, roasBefore] = await Promise.all([
        campaignRoas(row.mbaNumber, windows.last.from, windows.last.to),
        campaignRoas(row.mbaNumber, windows.prior.from, windows.prior.to),
      ])
      candidates.push({ client: row.clientName ?? "", campaign: row.campaignName ?? "", roas, roasBefore })
    } catch (err) {
      console.warn("[screen] results skipped a campaign", row.mbaNumber, err instanceof Error ? err.message : err)
    }
  }
  return { results: { asOfDate: yesterday, items: pickResults(candidates) }, complete: true }
}
