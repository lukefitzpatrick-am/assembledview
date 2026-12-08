import type { PortfolioChannelSources } from "@/lib/pacing/portfolio/loadPortfolioChannelSources"

/**
 * Plan version ids the channel rows were read from (search, social,
 * programmatic, ad serving). The fee snapshot read covers every one of them,
 * in the campaign detail and the book build alike, so a line's estimate is the
 * same on All live lines and in the campaign window (fee-map parity). A
 * composer cached before a newer publish still names its own version here.
 */
export function sourceVersionIds(
  sources: Pick<PortfolioChannelSources, "search" | "social" | "programmatic" | "adServing">,
): number[] {
  const ids = new Set<number>()
  for (const row of [...sources.search, ...sources.social, ...sources.programmatic, ...sources.adServing]) {
    if (Number.isInteger(row.mediaPlanVersionId) && row.mediaPlanVersionId > 0) ids.add(row.mediaPlanVersionId)
  }
  return [...ids]
}
