import {
  lineCardFromAdServing,
  lineCardFromProgrammatic,
  lineCardFromSearch,
  lineCardFromSocial,
  lineCardsFromDirectGroup,
  withReconciledLineExpected,
} from "@/lib/pacing/channel/lineCardModel"
import type { LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import type { PortfolioChannelSources } from "@/lib/pacing/portfolio/loadPortfolioChannelSources"
import type { CampaignPacingRow } from "@/lib/pacing/portfolio/types"
import {
  feePctForScheduleMedia,
  type FeePctsByVersionId,
} from "@/lib/delivery/directDigitalFeeLookup"
import { reconcileLineExpected } from "@/lib/spend/channelExpectedToDate"

/** One line card per plan line across the five channel composers. */
export function linesFromSources(
  sources: PortfolioChannelSources,
  asOf: string,
  feePcts: FeePctsByVersionId,
  oneNetMedia: boolean,
): LineCardModel[] {
  return [
    ...sources.search.map((row) =>
      lineCardFromSearch(row, asOf, feePctForScheduleMedia(feePcts, row.mediaPlanVersionId, "search"), oneNetMedia),
    ),
    ...sources.social.map((row) =>
      lineCardFromSocial(
        row,
        asOf,
        feePctForScheduleMedia(feePcts, row.mediaPlanVersionId, "socialMedia"),
        oneNetMedia,
      ),
    ),
    ...sources.programmatic.map((row) =>
      lineCardFromProgrammatic(
        row,
        asOf,
        feePctForScheduleMedia(feePcts, row.mediaPlanVersionId, row.channelFamily),
        oneNetMedia,
      ),
    ),
    ...sources.adServing.map((row) => lineCardFromAdServing(row, asOf)),
    ...sources.direct.flatMap((group) => lineCardsFromDirectGroup(group, asOf)),
  ]
}

/**
 * Shares each channel's campaign expected across its member lines, so line
 * expected adds up to the campaign figure. Verification-only lines are skipped.
 */
export function reconcileLinesToChannels(
  lines: LineCardModel[],
  channels: CampaignPacingRow["channels"] | undefined,
  asOf: string,
): LineCardModel[] {
  if (!channels || channels.length === 0) return lines
  const byId = new Map(lines.map((line) => [line.lineItemId.trim().toLowerCase(), line]))
  const next = new Map<string, LineCardModel>()
  for (const channel of channels) {
    const members = channel.lineItemIds
      .map((id) => byId.get(id.trim().toLowerCase()))
      .filter((line): line is LineCardModel => Boolean(line && !line.verificationOnly))
    if (members.length === 0) continue
    const allocated = reconcileLineExpected(
      channel.expectedToDate,
      members.map((line) => ({
        id: line.lineItemId,
        lineExpected: line.expectedToDate,
        plannedMedia: line.budget,
      })),
    )
    for (const line of members) {
      const dollars = allocated.get(line.lineItemId)
      if (dollars == null) continue
      next.set(line.lineItemId.trim().toLowerCase(), withReconciledLineExpected(line, dollars, asOf))
    }
  }
  return lines.map((line) => next.get(line.lineItemId.trim().toLowerCase()) ?? line)
}
