/**
 * Pure wall screen snapshot builder (wall screen D1). Takes plan rows already
 * read from the published cut and returns the aggregate the TV shows. Holds
 * no money: rows carry no money field, and the result is checked by
 * `assertNoMoney` before it is returned.
 */
import { addDaysISO } from "@/lib/dates/civil"
import { MEDIA_FAMILY, type MediaFamily } from "@/lib/design/mediaFamilies"
import { screenFamilyOf } from "@/lib/screen/channelFamily"
import {
  SCREEN_SNAPSHOT_VERSION,
  assertNoMoney,
  hasDollarFigure,
  type ScreenNews,
  type ScreenOptimisations,
  type ScreenCampaignResults,
  type ScreenCreatives,
  type ScreenResults,
  type ScreenPacing,
  type ScreenSnapshot,
} from "@/lib/screen/types"

/** One published, non-cancelled plan whose dates touch today to today + 30. */
export type ScreenCampaignRow = {
  mbaNumber: string
  clientName: string | null
  campaignName: string | null
  /** YYYY-MM-DD */
  startDate: string | null
  /** YYYY-MM-DD */
  endDate: string | null
  channels: string[]
}

export const UPCOMING_WINDOW_DAYS = 30
const UPCOMING_SHOWN = 4
const CLIENT_NAMES_SHOWN = 24
const PUBLISHER_NAMES_SHOWN = 48

/** Trimmed, single-spaced, and empty when it carries a dollar figure (D1). */
function clean(value: string | null | undefined): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim()
  return hasDollarFigure(text) ? "" : text
}

/** Distinct by lower case, first spelling wins, sorted A to Z. */
function distinctNames(values: Iterable<string | null | undefined>): string[] {
  const byKey = new Map<string, string>()
  for (const v of values) {
    const name = clean(v)
    if (!name) continue
    const key = name.toLowerCase()
    if (!byKey.has(key)) byKey.set(key, name)
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "en-AU"))
}

function familiesOf(channels: readonly string[]): MediaFamily[] {
  const out = new Set<MediaFamily>()
  for (const c of channels) {
    const f = screenFamilyOf(c)
    if (f) out.add(f)
  }
  return [...out]
}

function isLiveOn(row: ScreenCampaignRow, today: string): boolean {
  return !!row.startDate && !!row.endDate && row.startDate <= today && today <= row.endDate
}

function isUpcomingFrom(row: ScreenCampaignRow, today: string): boolean {
  const last = addDaysISO(today, UPCOMING_WINDOW_DAYS)
  return !!row.startDate && row.startDate > today && row.startDate <= last
}

export function buildScreenSnapshot(input: {
  today: string
  builtAt: string
  campaigns: readonly ScreenCampaignRow[]
  /** Publisher text on line items of the campaigns live today. */
  livePublishers: readonly (string | null)[]
  pacing: ScreenPacing | null
  news?: ScreenNews | null
  optimisations?: ScreenOptimisations | null
  results?: ScreenResults | null
  campaignResults?: ScreenCampaignResults | null
  creative?: ScreenCreatives | null
}): ScreenSnapshot {
  const live = input.campaigns.filter((r) => isLiveOn(r, input.today))
  const upcoming = input.campaigns
    .filter((r) => isUpcomingFrom(r, input.today))
    .sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "") || a.mbaNumber.localeCompare(b.mbaNumber))

  const perClient = new Map<string, { name: string; campaigns: number }>()
  for (const r of live) {
    const name = clean(r.clientName)
    if (!name) continue
    const key = name.toLowerCase()
    const cur = perClient.get(key) ?? { name, campaigns: 0 }
    cur.campaigns += 1
    perClient.set(key, cur)
  }
  const clientNames = [...perClient.values()]
    .sort((a, b) => b.campaigns - a.campaigns || a.name.localeCompare(b.name, "en-AU"))
    .map((c) => c.name)

  const familyCounts = new Map<MediaFamily, number>()
  for (const r of live) for (const f of familiesOf(r.channels)) familyCounts.set(f, (familyCounts.get(f) ?? 0) + 1)
  const byFamily = [...familyCounts]
    .map(([family, campaigns]) => ({ family, label: MEDIA_FAMILY[family].label, campaigns }))
    .sort((a, b) => b.campaigns - a.campaigns || a.label.localeCompare(b.label))

  const publishers = distinctNames(input.livePublishers)

  const snapshot: ScreenSnapshot = {
    version: SCREEN_SNAPSHOT_VERSION,
    builtAt: input.builtAt,
    asOfDate: input.today,
    live: {
      campaigns: live.length,
      clients: perClient.size,
      clientNames: clientNames.slice(0, CLIENT_NAMES_SHOWN),
      byFamily,
    },
    upcoming: {
      campaigns: upcoming.length,
      next: upcoming.slice(0, UPCOMING_SHOWN).map((r) => ({
        client: clean(r.clientName) || "Client",
        campaign: clean(r.campaignName) || "Campaign",
        startDate: r.startDate ?? "",
        families: familiesOf(r.channels).map((f) => MEDIA_FAMILY[f].label),
      })),
    },
    publishers: { count: publishers.length, names: publishers.slice(0, PUBLISHER_NAMES_SHOWN) },
    pacing: input.pacing,
    news: input.news ?? null,
    optimisations: input.optimisations ?? null,
    results: input.results
      ? {
          asOfDate: input.results.asOfDate,
          items: input.results.items
            .map((r) => ({ ...r, client: clean(r.client), campaign: clean(r.campaign) || "Campaign" }))
            .filter((r) => r.client),
        }
      : null,
    campaignResults: input.campaignResults
      ? {
          asOfDate: input.campaignResults.asOfDate,
          items: input.campaignResults.items
            .map((r) => ({ ...r, client: clean(r.client), campaign: clean(r.campaign) || "Campaign" }))
            .filter((r) => r.client),
        }
      : null,
    creative: input.creative
      ? {
          asOfDate: input.creative.asOfDate,
          items: input.creative.items
            .map((c) => ({ ...c, client: clean(c.client), campaign: clean(c.campaign) || "Campaign" }))
            .filter((c) => c.client),
        }
      : null,
  }
  assertNoMoney(snapshot)
  return snapshot
}
