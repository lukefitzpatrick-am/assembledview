/**
 * Wall screen industry news (wall screen D5). Pure: parses RSS 2.0 and Atom
 * feeds into headlines and picks the few the TV shows. Headline, source and
 * link only, never article text. D1: a headline with a dollar figure is
 * dropped, because the screen never shows a dollar amount.
 */
import { hasDollarFigure, type ScreenNews, type ScreenNewsItem } from "@/lib/screen/types"

/** Headlines older than this are not shown. */
const NEWS_MAX_AGE_MS = 48 * 60 * 60 * 1000
/** Headlines on the slide. */
const NEWS_SHOWN = 5
/** News is fetched again once the stored copy is this old. */
export const NEWS_REFRESH_MS = 55 * 60 * 1000
/** Stored news older than this is dropped when every feed fails. */
export const NEWS_KEEP_MS = 24 * 60 * 60 * 1000

const TITLE_MAX = 160

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return ""
      const ch = String.fromCodePoint(n)
      // Dashes and curly quotes read as plain punctuation on the screen.
      if (n === 0x2013 || n === 0x2014) return "-"
      if (n === 0x2018 || n === 0x2019) return "'"
      if (n === 0x201c || n === 0x201d) return '"'
      return ch
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole
  })
}

/** Text of the first `<tag>` inside `block`, CDATA unwrapped, tags stripped, entities decoded. */
function tagText(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"))
  if (!m) return ""
  const raw = m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  return decodeEntities(raw.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
}

/** Atom `<link href>`: the alternate link, or the first link without a rel. */
function atomLink(block: string): string {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]!)
  const pick = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => !/\brel=/i.test(a))
  const href = pick?.match(/href=["']([^"']+)["']/i)?.[1]
  return href ? decodeEntities(href).trim() : ""
}

/** An https link on the feed's own site, or "". */
function safeLink(link: string, feedUrl: string): string {
  try {
    const u = new URL(link)
    const site = new URL(feedUrl).hostname.replace(/^www\./, "")
    const host = u.hostname.replace(/^www\./, "")
    if (u.protocol !== "https:" || (host !== site && !host.endsWith(`.${site}`))) return ""
    return hasDollarFigure(u.href) ? "" : u.href
  } catch {
    return ""
  }
}

function isoOrNull(value: string): string | null {
  const t = Date.parse(value)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** Headlines in one RSS 2.0 or Atom feed. Items with no title, no date or a dollar figure are left out. */
export function parseNewsFeed(xml: string, feed: { source: string; url: string }): ScreenNewsItem[] {
  const blocks = [
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => ({ body: m[1]!, atom: false })),
    ...[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].map((m) => ({ body: m[1]!, atom: true })),
  ]
  const out: ScreenNewsItem[] = []
  for (const b of blocks) {
    const title = tagText(b.body, "title")
    const publishedAt = isoOrNull(
      b.atom ? tagText(b.body, "published") || tagText(b.body, "updated") : tagText(b.body, "pubDate") || tagText(b.body, "dc:date"),
    )
    if (!title || title.length > TITLE_MAX || !publishedAt || hasDollarFigure(title)) continue
    const link = safeLink(b.atom ? atomLink(b.body) : tagText(b.body, "link"), feed.url)
    out.push({ source: feed.source, title, link, publishedAt })
  }
  return out
}

/**
 * The headlines the TV shows: the last 48 hours, newest first, one per source
 * in turn so no single title fills the slide, at most five, and a headline
 * that two titles both carry shows once.
 */
export function pickNews(items: readonly ScreenNewsItem[], now: Date): ScreenNewsItem[] {
  const cutoff = now.getTime() - NEWS_MAX_AGE_MS
  const seen = new Set<string>()
  const bySource = new Map<string, ScreenNewsItem[]>()
  const fresh = items
    .filter((i) => {
      const t = Date.parse(i.publishedAt)
      return t >= cutoff && t <= now.getTime() + 60 * 60 * 1000
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  for (const i of fresh) {
    const key = i.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    if (seen.has(key)) continue
    seen.add(key)
    bySource.set(i.source, [...(bySource.get(i.source) ?? []), i])
  }
  const queues = [...bySource.values()]
  const picked: ScreenNewsItem[] = []
  while (picked.length < NEWS_SHOWN && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift()
      if (next && picked.length < NEWS_SHOWN) picked.push(next)
    }
  }
  return picked.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}

/**
 * News for a new snapshot: the fresh headlines when there are any, else the
 * stored copy while it is under a day old (not due yet, or every feed failed).
 * `fetched` is null when no fetch ran.
 */
export function chooseNews(input: { stored: ScreenNews | null; now: Date; fetched: ScreenNewsItem[] | null }): ScreenNews | null {
  const { stored, now } = input
  if (input.fetched) {
    const items = pickNews(input.fetched, now)
    if (items.length > 0) return { fetchedAt: now.toISOString(), items }
  }
  return stored && now.getTime() - Date.parse(stored.fetchedAt) < NEWS_KEEP_MS ? stored : null
}

/** True when the stored news is old enough to fetch again. */
export function newsIsDue(stored: ScreenNews | null, now: Date): boolean {
  return !stored || now.getTime() - Date.parse(stored.fetchedAt) >= NEWS_REFRESH_MS
}
