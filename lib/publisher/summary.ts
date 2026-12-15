import type { PublisherCampaignRow } from "@/lib/types/publisher"

export type PublisherCampaignSummary = {
  /** Media booked with this publisher this financial year, ex GST. */
  bookedFy: number
  clients: number
  /** Campaigns running today (start on or before, end on or after). */
  live: number
  /** The next campaign to start after today, if any. */
  next: { startDate: string; campaignName: string; clientName: string } | null
}

/** Counters for the publisher page, from its campaigns this financial year. `today` is YYYY-MM-DD (Melbourne). */
export function summarisePublisherCampaigns(campaigns: readonly PublisherCampaignRow[], today: string): PublisherCampaignSummary {
  let bookedFy = 0
  let live = 0
  let next: PublisherCampaignSummary["next"] = null
  const clients = new Set<string>()
  for (const row of campaigns) {
    bookedFy += Number.isFinite(row.publisherSpendFy) ? row.publisherSpendFy : 0
    if (row.clientName.trim()) clients.add(row.clientName.trim().toLowerCase())
    const start = row.startDate.slice(0, 10)
    const end = row.endDate.slice(0, 10)
    if (start && end && start <= today && end >= today) live += 1
    if (start > today && (!next || start < next.startDate)) {
      next = { startDate: start, campaignName: row.campaignName, clientName: row.clientName }
    }
  }
  return { bookedFy, clients: clients.size, live, next }
}
