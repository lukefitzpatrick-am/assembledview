import { describe, expect, it } from "vitest"

import { NEWS_KEEP_MS, NEWS_REFRESH_MS, chooseNews, newsIsDue, parseNewsFeed, pickNews } from "@/lib/screen/news"
import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { findMoney, type ScreenNewsItem } from "@/lib/screen/types"

const NOW = new Date("2026-12-10T23:00:00.000Z")
const BANDT = { source: "B&T", url: "https://www.bandt.com.au/feed/" }

function rss(items: string): string {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>${items}</channel></rss>`
}

function item(over: { title?: string; link?: string; date?: string } = {}): string {
  return `<item><title>${over.title ?? "Agency wins account"}</title><link>${over.link ?? "https://www.bandt.com.au/agency-wins/"}</link><pubDate>${over.date ?? "Thu, 10 Dec 2026 20:00:00 +0000"}</pubDate><description>Body text never shown</description></item>`
}

function news(source: string, title: string, hoursAgo: number): ScreenNewsItem {
  return { source, title, link: "", publishedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() }
}

describe("parseNewsFeed", () => {
  it("reads title, link and date from RSS, and no article text", () => {
    const out = parseNewsFeed(rss(item()), BANDT)
    expect(out).toEqual([
      { source: "B&T", title: "Agency wins account", link: "https://www.bandt.com.au/agency-wins/", publishedAt: "2026-12-10T20:00:00.000Z" },
    ])
    expect(JSON.stringify(out)).not.toContain("Body text")
  })

  it("unwraps CDATA and decodes entities, with plain dashes and quotes", () => {
    const out = parseNewsFeed(rss(item({ title: "<![CDATA[Nine &amp; Seven &#8211; the &#8216;big&#8217; one]]>" })), BANDT)
    expect(out[0]!.title).toBe("Nine & Seven - the 'big' one")
  })

  it("drops a headline with a dollar figure (D1)", () => {
    const out = parseNewsFeed(rss(item({ title: "Network posts $40m loss" }) + item({ title: "AUD 5m pitch" }) + item()), BANDT)
    expect(out.map((i) => i.title)).toEqual(["Agency wins account"])
  })

  it("keeps the headline but blanks a link off the source's site or not https", () => {
    const out = parseNewsFeed(
      rss(item({ link: "https://evil.example/x" }) + item({ link: "http://www.bandt.com.au/x" }) + item({ link: "https://bandt.com.au/ok" })),
      BANDT,
    )
    expect(out.map((i) => i.link)).toEqual(["", "", "https://bandt.com.au/ok"])
  })

  it("skips items with no title or no readable date", () => {
    expect(parseNewsFeed(rss(item({ title: "" }) + item({ date: "not a date" })), BANDT)).toEqual([])
  })

  it("reads Atom entries", () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Atom story</title><link rel="alternate" href="https://www.bandt.com.au/atom/"/><updated>2026-12-10T21:00:00Z</updated></entry></feed>`
    expect(parseNewsFeed(atom, BANDT)).toEqual([
      { source: "B&T", title: "Atom story", link: "https://www.bandt.com.au/atom/", publishedAt: "2026-12-10T21:00:00.000Z" },
    ])
  })
})

describe("pickNews", () => {
  it("keeps the last 48 hours, newest first, at most five", () => {
    const out = pickNews(
      [news("B&T", "a", 1), news("Mi3", "b", 2), news("AdNews", "c", 3), news("Mumbrella", "d", 4), news("B&T", "e", 5), news("Mi3", "f", 6), news("B&T", "old", 49)],
      NOW,
    )
    expect(out.map((i) => i.title)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("takes one per source in turn so one title can't fill the slide", () => {
    const bandt = [1, 2, 3, 4, 5, 6].map((h) => news("B&T", `b${h}`, h))
    const out = pickNews([...bandt, news("Mi3", "m1", 20)], NOW)
    expect(out.map((i) => i.title)).toEqual(["b1", "b2", "b3", "b4", "m1"])
  })

  it("shows a story two titles both carry once", () => {
    const out = pickNews([news("B&T", "Big News!", 1), news("Mi3", "big news", 2)], NOW)
    expect(out).toHaveLength(1)
  })
})

describe("chooseNews", () => {
  const stored = { fetchedAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(), items: [news("B&T", "stored", 1)] }

  it("fetches when there is no stored copy or it is 55 minutes old", () => {
    expect(newsIsDue(null, NOW)).toBe(true)
    expect(newsIsDue(stored, NOW)).toBe(false)
    expect(newsIsDue({ ...stored, fetchedAt: new Date(NOW.getTime() - NEWS_REFRESH_MS).toISOString() }, NOW)).toBe(true)
  })

  it("uses fresh headlines when there are any", () => {
    const out = chooseNews({ stored, now: NOW, fetched: [news("Mi3", "fresh", 1)] })
    expect(out).toEqual({ fetchedAt: NOW.toISOString(), items: [news("Mi3", "fresh", 1)] })
  })

  it("keeps the stored copy when no fetch ran or every feed failed, for up to a day", () => {
    expect(chooseNews({ stored, now: NOW, fetched: null })).toBe(stored)
    expect(chooseNews({ stored, now: NOW, fetched: [] })).toBe(stored)
    const old = { ...stored, fetchedAt: new Date(NOW.getTime() - NEWS_KEEP_MS).toISOString() }
    expect(chooseNews({ stored: old, now: NOW, fetched: null })).toBeNull()
  })
})

describe("snapshot with news", () => {
  it("carries the headlines and stays money free", () => {
    const s = buildScreenSnapshot({
      today: "2026-12-11",
      builtAt: NOW.toISOString(),
      campaigns: [],
      livePublishers: [],
      pacing: null,
      news: { fetchedAt: NOW.toISOString(), items: [news("B&T", "Agency wins account", 1)] },
    })
    expect(s.news?.items).toHaveLength(1)
    expect(findMoney(s)).toEqual([])
  })
})
