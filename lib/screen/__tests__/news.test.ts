import { describe, expect, it } from "vitest"

import { NEWS_KEEP_MS, NEWS_REFRESH_MS, chooseNews, feedImageOf, newsIsDue, pageImageOf, parseNewsFeed, pickNews } from "@/lib/screen/news"
import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { findMoney, type ScreenNewsItem } from "@/lib/screen/types"

const NOW = new Date("2026-12-10T23:00:00.000Z")
const BANDT = { source: "B&T", url: "https://www.bandt.com.au/feed/" }

function rss(items: string): string {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>${items}</channel></rss>`
}

function item(over: { title?: string; link?: string; date?: string; description?: string } = {}): string {
  return `<item><title>${over.title ?? "Agency wins account"}</title><link>${over.link ?? "https://www.bandt.com.au/agency-wins/"}</link><pubDate>${over.date ?? "Thu, 10 Dec 2026 20:00:00 +0000"}</pubDate><description>${over.description ?? "A standfirst."}</description><content:encoded>Article body never shown</content:encoded></item>`
}

function news(source: string, title: string, hoursAgo: number): ScreenNewsItem {
  return { source, title, summary: "", link: "", publishedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() }
}

describe("parseNewsFeed", () => {
  it("reads title, standfirst, link and date from RSS, and never the article body", () => {
    const out = parseNewsFeed(rss(item()), BANDT)
    expect(out).toEqual([
      {
        source: "B&T",
        title: "Agency wins account",
        summary: "A standfirst.",
        link: "https://www.bandt.com.au/agency-wins/",
        publishedAt: "2026-12-10T20:00:00.000Z",
      },
    ])
    expect(JSON.stringify(out)).not.toContain("Article body")
  })

  it("cleans the standfirst: tags, WordPress tails, dollar sentences, about two sentences", () => {
    const description =
      "<![CDATA[<p>Nine has a new boss. Revenue hit $40m this year. She starts in March. Then a long third sentence that runs on and on well past the point where a wall screen could show it, so it is cut off here and never reaches the screen at all, not even a bit of it [&#8230;]</p><p>The post Nine names a boss appeared first on B&amp;T.</p>]]>"
    const [story] = parseNewsFeed(rss(item({ description })), BANDT)
    expect(story!.summary).toBe("Nine has a new boss. She starts in March.")
  })

  it("strips HTML a feed has escaped, and keeps a summary that mentions a post", () => {
    const [story] = parseNewsFeed(rss(item({ description: "&lt;p&gt;The post-Christmas lull is real. Agencies feel it.&lt;/p&gt;" })), BANDT)
    expect(story!.summary).toBe("The post-Christmas lull is real. Agencies feel it.")
  })

  it("leaves the summary empty when the description only repeats the title", () => {
    const [story] = parseNewsFeed(rss(item({ description: "Agency wins account" })), BANDT)
    expect(story!.summary).toBe("")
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
      { source: "B&T", title: "Atom story", summary: "", link: "https://www.bandt.com.au/atom/", publishedAt: "2026-12-10T21:00:00.000Z" },
    ])
  })
})

describe("pickNews", () => {
  const ORDER = ["B&T", "Mi3", "AdNews", "Mumbrella"]

  it("takes each publisher's newest story from the last 72 hours, in feed-list order", () => {
    const out = pickNews(
      [news("Mumbrella", "m", 1), news("B&T", "b-old", 5), news("B&T", "b-new", 2), news("Mi3", "stale", 73), news("AdNews", "a", 3)],
      NOW,
      ORDER,
    )
    expect(out.map((i) => `${i.source}:${i.title}`)).toEqual(["B&T:b-new", "AdNews:a", "Mumbrella:m"])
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
    const out = chooseNews({ stored, now: NOW, fetched: [news("Mi3", "fresh", 1)], sourceOrder: ["Mi3"] })
    expect(out).toEqual({ fetchedAt: NOW.toISOString(), items: [news("Mi3", "fresh", 1), news("B&T", "stored", 1)] })
  })

  it("keeps a publisher's stored story when only its feed failed", () => {
    const both = { fetchedAt: stored.fetchedAt, items: [news("B&T", "old b", 5), news("Mi3", "old m", 5)] }
    const out = chooseNews({ stored: both, now: NOW, fetched: [news("B&T", "new b", 1)], sourceOrder: ["B&T", "Mi3"] })
    expect(out?.items.map((i) => i.title)).toEqual(["new b", "old m"])
  })

  it("keeps the stored copy when no fetch ran or every feed failed, for up to a day", () => {
    expect(chooseNews({ stored, now: NOW, fetched: null, sourceOrder: [] })).toBe(stored)
    expect(chooseNews({ stored, now: NOW, fetched: [], sourceOrder: [] })).toBe(stored)
    const old = { ...stored, fetchedAt: new Date(NOW.getTime() - NEWS_KEEP_MS).toISOString() }
    expect(chooseNews({ stored: old, now: NOW, fetched: null, sourceOrder: [] })).toBeNull()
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

describe("news images", () => {
  const FEED = BANDT.url

  it("takes media:content, then media:thumbnail, then an image enclosure", () => {
    expect(feedImageOf('<media:content url="https://cdn.example.com/a.jpg" medium="image" />', FEED)).toBe("https://cdn.example.com/a.jpg")
    expect(feedImageOf('<media:thumbnail url="https://cdn.example.com/t.png"/>', FEED)).toBe("https://cdn.example.com/t.png")
    expect(feedImageOf('<enclosure url="https://cdn.example.com/e.webp" type="image/webp" length="1"/>', FEED)).toBe("https://cdn.example.com/e.webp")
    expect(feedImageOf('<enclosure url="https://cdn.example.com/a.mp3" type="audio/mpeg"/>', FEED)).toBe("")
  })

  it("falls back to the first img in the item's HTML, escaped or in CDATA", () => {
    expect(feedImageOf('<description>&lt;img src="https://www.bandt.com.au/wp-content/x.jpg" /&gt; Text</description>', FEED)).toBe(
      "https://www.bandt.com.au/wp-content/x.jpg",
    )
    expect(feedImageOf('<content:encoded><![CDATA[<p><img class="a" src="/wp-content/y.jpg"></p>]]></content:encoded>', FEED)).toBe(
      "https://www.bandt.com.au/wp-content/y.jpg",
    )
  })

  it("keeps https only and never a dollar figure", () => {
    expect(feedImageOf('<media:thumbnail url="http://cdn.example.com/t.png"/>', FEED)).toBe("")
    expect(feedImageOf('<media:thumbnail url="javascript:alert(1)"/>', FEED)).toBe("")
    expect(feedImageOf('<media:thumbnail url="https://cdn.example.com/$50-deal.png"/>', FEED)).toBe("")
  })

  it("reads og:image from an article page in either attribute order", () => {
    const page = "https://www.bandt.com.au/story/"
    expect(pageImageOf('<head><meta property="og:image" content="https://cdn.example.com/og.jpg"></head>', page)).toBe("https://cdn.example.com/og.jpg")
    expect(pageImageOf('<meta content="/img/og.jpg" property="og:image" />', page)).toBe("https://www.bandt.com.au/img/og.jpg")
    expect(pageImageOf('<meta name="twitter:image" content="https://cdn.example.com/tw.jpg">', page)).toBe("https://cdn.example.com/tw.jpg")
    expect(pageImageOf("<title>No image</title>", page)).toBe("")
  })

  it("puts the feed image on the parsed item, and leaves it off when there is none", () => {
    const withImage = item().replace("</item>", '<media:content url="https://cdn.example.com/a.jpg" medium="image"/></item>')
    expect(parseNewsFeed(rss(withImage), BANDT)[0]?.image).toBe("https://cdn.example.com/a.jpg")
    expect(parseNewsFeed(rss(item()), BANDT)[0]).not.toHaveProperty("image")
  })
})
