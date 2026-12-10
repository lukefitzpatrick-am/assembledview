/**
 * Reads the wall screen news feeds (wall screen D5). Fixed list from
 * lib/config/endpoints.ts, eight seconds per feed, all four at once. A feed
 * that fails is logged and skipped. Null when every feed failed.
 */
import "server-only"

import { SCREEN_NEWS_FEEDS } from "@/lib/config/endpoints"
import { parseNewsFeed } from "@/lib/screen/news"
import type { ScreenNewsItem } from "@/lib/screen/types"

const FEED_TIMEOUT_MS = 8_000
const FEED_MAX_CHARS = 2_000_000

export async function fetchScreenNews(fetchImpl: typeof fetch = fetch): Promise<ScreenNewsItem[] | null> {
  const results = await Promise.allSettled(
    SCREEN_NEWS_FEEDS.map(async (feed) => {
      const res = await fetchImpl(feed.url, {
        headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml", "user-agent": "AssembledViewWallScreen/1.0" },
        signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
        cache: "no-store",
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const xml = (await res.text()).slice(0, FEED_MAX_CHARS)
      return parseNewsFeed(xml, feed)
    }),
  )
  const items: ScreenNewsItem[] = []
  let answered = 0
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      answered += 1
      items.push(...r.value)
    } else {
      console.warn("[screen] news feed failed", SCREEN_NEWS_FEEDS[i]!.source, r.reason instanceof Error ? r.reason.message : r.reason)
    }
  })
  return answered > 0 ? items : null
}
