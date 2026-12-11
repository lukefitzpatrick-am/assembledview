/**
 * Reads the wall screen news feeds (wall screen D5). Fixed list from
 * lib/config/endpoints.ts, eight seconds per feed, all at once. A feed
 * that fails is logged and skipped. Null when every feed failed. A lead story
 * whose feed item carries no image gets its article's og:image (one page read
 * per lead story, on the publisher's own site, six seconds each).
 */
import "server-only"

import { SCREEN_NEWS_FEEDS } from "@/lib/config/endpoints"
import { pageImageOf, parseNewsFeed, pickNews } from "@/lib/screen/news"
import type { ScreenNewsItem } from "@/lib/screen/types"

const FEED_TIMEOUT_MS = 8_000
const FEED_MAX_CHARS = 2_000_000
const PAGE_TIMEOUT_MS = 6_000
/** og:image sits in the page head, so only the start of the page is read. */
const PAGE_MAX_CHARS = 600_000
const USER_AGENT = "AssembledViewWallScreen/1.0"

async function articleImage(link: string, fetchImpl: typeof fetch): Promise<string> {
  try {
    const res = await fetchImpl(link, {
      headers: { accept: "text/html", "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      cache: "no-store",
      redirect: "follow",
    })
    if (!res.ok) return ""
    return pageImageOf((await res.text()).slice(0, PAGE_MAX_CHARS), res.url || link)
  } catch (err) {
    console.warn("[screen] news image read failed", err instanceof Error ? err.message : err)
    return ""
  }
}

export async function fetchScreenNews(fetchImpl: typeof fetch = fetch, now: Date = new Date()): Promise<ScreenNewsItem[] | null> {
  const results = await Promise.allSettled(
    SCREEN_NEWS_FEEDS.map(async (feed) => {
      const res = await fetchImpl(feed.url, {
        headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml", "user-agent": USER_AGENT },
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
  if (answered === 0) return null
  // Only the lead stories reach the screen, so only they need an image.
  const leads = pickNews(items, now, SCREEN_NEWS_FEEDS.map((f) => f.source)).filter((i) => !i.image && i.link)
  const found = await Promise.all(leads.map((i) => articleImage(i.link, fetchImpl)))
  const images = new Map(leads.map((lead, k) => [lead, found[k]!] as const))
  return items.map((i) => {
    const image = images.get(i)
    return image ? { ...i, image } : i
  })
}
