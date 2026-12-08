import "server-only"

import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import {
  mapAdServingChannelFamilyToMediaType,
  mapProgrammaticChannelFamilyToMediaType,
} from "@/lib/pacing/filters/applyPacingRowFilters"
import { buildCampaignPacingRows } from "@/lib/pacing/portfolio/buildCampaignPacingRows"
import type { PortfolioChannelSources } from "@/lib/pacing/portfolio/loadPortfolioChannelSources"
import { linesFromSources, oneCardPerLine, reconcileLinesToChannels } from "./buildLineCards"
import { lineDailyMatchesCard } from "./lineDeepDive"
import { platformLevelsByLine } from "./platformLevels"
import type { PacingLine } from "./types"

function key(value: string): string {
  return value.trim().toLowerCase()
}

/** Media filter value per line id (the toolbar's Media options). */
function mediaTypeByLineId(sources: PortfolioChannelSources): Map<string, string> {
  const out = new Map<string, string>()
  // Direct first: a fixed-cost line also on a platform keeps the platform's channel.
  for (const group of sources.direct) {
    for (const line of group.lineItems) out.set(key(line.lineItemId), "direct")
  }
  for (const row of sources.search) out.set(key(row.lineItemId), "search")
  for (const row of sources.social) out.set(key(row.lineItemId), "social")
  for (const row of sources.programmatic) {
    out.set(key(row.lineItemId), mapProgrammaticChannelFamilyToMediaType(row.channelFamily))
  }
  for (const row of sources.adServing) {
    out.set(key(row.lineItemId), mapAdServingChannelFamilyToMediaType(row.channelFamily))
  }
  return out
}

/** Each line's last 14 days from its composer row (`recentDaily`), first row per line id. */
function recentDailyByLineId(sources: PortfolioChannelSources): Map<string, number[]> {
  const out = new Map<string, number[]>()
  for (const row of [...sources.search, ...sources.social, ...sources.programmatic, ...sources.adServing]) {
    const id = key(row.lineItemId)
    if (row.recentDaily && !out.has(id)) out.set(id, row.recentDaily)
  }
  return out
}

/**
 * Every line on a campaign listed on admin pacing, built from the same
 * channel rows and campaign expected as the Campaigns tab, so a line's
 * numbers match its campaign and the campaign detail.
 * shortcut: a channel source timeout throws and the page shows its error state;
 * upgrade to partial results if timeouts show up in the logs.
 */
export async function buildPacingLines(args: {
  asOfDate: string
  countToDate: string
  allowedClientSlugs: Set<string> | null
}): Promise<PacingLine[]> {
  const built = await buildCampaignPacingRows({
    asOfDate: args.asOfDate,
    countToDate: args.countToDate,
    allowedClientSlugs: args.allowedClientSlugs,
  })
  return linesFromBuild(built, args.countToDate)
}

/**
 * The lines of a finished campaign build. The 8am portfolio build calls this
 * with its own build, so the stored lines match the stored campaign rows.
 */
export function linesFromBuild(
  built: Awaited<ReturnType<typeof buildCampaignPacingRows>>,
  countToDate: string,
): PacingLine[] {
  const listed = new Map(built.rows.map((row) => [key(row.mbaNumber), row]))
  const cards: LineCardModel[] = oneCardPerLine(linesFromSources(
    built.sources,
    countToDate,
    built.feePctsByVersionId,
    built.oneNetMedia,
  ))
    .filter((line) => listed.has(key(line.mba)))
    // Direct cards never set `ended`; the listed campaign row knows.
    .map((line) => (listed.get(key(line.mba))?.ended && !line.ended ? { ...line, ended: true } : line))
  const reconciled = reconcileLinesToChannels(
    cards,
    built.rows.flatMap((row) => row.channels),
    countToDate,
  )
  const media = mediaTypeByLineId(built.sources)
  const levels = platformLevelsByLine(built.sources)
  const recent = recentDailyByLineId(built.sources)
  return reconciled.map((line) => {
    const lineLevels = line.channel === "direct" ? undefined : levels.get(key(line.lineItemId))
    // Only where the daily platform rows add up to the card, as on the line page.
    const lineRecent = lineDailyMatchesCard(line) ? recent.get(key(line.lineItemId)) : undefined
    return {
      ...line,
      mediaType: media.get(key(line.lineItemId)) ?? line.channel,
      ...(lineLevels ? { levels: lineLevels } : {}),
      ...(lineRecent ? { recentDaily: lineRecent } : {}),
    }
  })
}
