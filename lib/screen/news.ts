/**
 * Wall screen industry news (wall screen D5). Pure: parses RSS 2.0 and Atom
 * feeds and picks each publisher's lead story: the newest item in its feed,
 * with the publisher's own standfirst from the feed as the summary (Luke,
 * 10 Dec: one or two stories per slide). Never the article body. D1: a
 * headline with a dollar figure is skipped for the next story, and a summary
 * sentence with one is dropped.
 */
import { hasDollarFigure, type ScreenNews, type ScreenNewsItem } from "@/lib/screen/types"

/** Stories older than this are not shown. */
const NEWS_MAX_AGE_MS = 72 * 60 * 60 * 1000
/** The summary is cut at a sentence end before this many characters. */
const SUMMARY_MAX = 260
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
  // Strip tags, decode, then strip again: some feeds escape their HTML (&lt;p&gt;).
  return decodeEntities(raw.replace(/<[^>]*>/g, " "))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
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

/**
 * The feed's description as a short summary: tags stripped, WordPress's
 * "The post ... appeared first on ..." and "[...]" tails removed, sentences
 * with a dollar figure dropped (D1), cut at a sentence end.
 */
function summaryOf(description: string, title: string): string {
  const text = description
    .replace(/\s*The post [^.]{0,200}? appeared first on [^.]{0,80}\.?\s*$/i, "")
    .replace(/\s*(\[(…|\.\.\.|&hellip;)\]|…|\.\.\.)\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!text || text.toLowerCase() === title.toLowerCase()) return ""
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [text]
  let out = ""
  for (const raw of sentences) {
    const sentence = raw.trim()
    if (!sentence || hasDollarFigure(sentence)) continue
    // A trailing fragment the publisher cut off reads badly after whole sentences.
    if (out && !/[.!?]["')\]]*$/.test(sentence)) break
    const next = out ? `${out} ${sentence}` : sentence
    if (next.length > SUMMARY_MAX) break
    out = next
  }
  if (!out) {
    const first = sentences.map((x) => x.trim()).find((x) => x && !hasDollarFigure(x)) ?? ""
    out = first.length > SUMMARY_MAX ? `${first.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, "")}...` : first
  }
  return out
}

/** Longest image URL kept. */
const IMAGE_URL_MAX = 800

/**
 * An https image URL resolved against `base`, or "". Any host, since
 * publishers serve images from CDNs; the TV loads it directly.
 */
function safeImage(url: string, base: string): string {
  try {
    const u = new URL(decodeEntities(url.trim()), base)
    if (u.protocol !== "https:" || u.href.length > IMAGE_URL_MAX || hasDollarFigure(u.href)) return ""
    return u.href
  } catch {
    return ""
  }
}

function attr(tag: string, name: string): string {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1] ?? ""
}

/** The raw (unstripped) contents of the first `<tag>`, CDATA unwrapped and entities decoded. */
function tagHtml(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"))
  return m ? decodeEntities(m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : ""
}

/**
 * The story's key image from the feed item: media:content or media:thumbnail,
 * an image enclosure, then the first <img> in the item's HTML. "" when none.
 */
export function feedImageOf(block: string, feedUrl: string): string {
  const tags = [...block.matchAll(/<(media:content|media:thumbnail|enclosure)\b[^>]*>/gi)].map((m) => ({ name: m[1]!.toLowerCase(), tag: m[0] }))
  const candidates: string[] = []
  for (const t of tags) {
    const url = attr(t.tag, "url")
    if (!url) continue
    const type = attr(t.tag, "type").toLowerCase()
    const medium = attr(t.tag, "medium").toLowerCase()
    const looksImage = /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url)
    if (t.name === "media:thumbnail" || medium === "image" || type.startsWith("image/") || (t.name === "media:content" && !type && !medium && looksImage)) {
      candidates.push(url)
    }
  }
  for (const tag of ["content:encoded", "description", "content", "summary"]) {
    const img = tagHtml(block, tag).match(/<img\b[^>]*>/i)?.[0]
    const src = img ? attr(img, "src") : ""
    if (src) candidates.push(src)
  }
  for (const c of candidates) {
    const safe = safeImage(c, feedUrl)
    if (safe) return safe
  }
  return ""
}

/** og:image (or twitter:image) from an article page's HTML, resolved against the page URL, or "". */
export function pageImageOf(html: string, pageUrl: string): string {
  for (const want of ["og:image:secure_url", "og:image", "twitter:image"]) {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      const tag = m[0]
      const key = (attr(tag, "property") || attr(tag, "name")).toLowerCase()
      if (key !== want) continue
      const safe = safeImage(attr(tag, "content"), pageUrl)
      if (safe) return safe
    }
  }
  return ""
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
    const description = b.atom ? tagText(b.body, "summary") : tagText(b.body, "description")
    const image = feedImageOf(b.body, feed.url)
    out.push({ source: feed.source, title, summary: summaryOf(description, title), link, publishedAt, ...(image ? { image } : {}) })
  }
  return out
}

/**
 * Each publisher's lead story: its newest item from the last 72 hours, in
 * feed-list order (`SCREEN_NEWS_FEEDS`: B&T, then Mumbrella). A publisher with nothing
 * recent is left out.
 */
export function pickNews(items: readonly ScreenNewsItem[], now: Date, sourceOrder: readonly string[]): ScreenNewsItem[] {
  const cutoff = now.getTime() - NEWS_MAX_AGE_MS
  const lead = new Map<string, ScreenNewsItem>()
  for (const i of items) {
    const t = Date.parse(i.publishedAt)
    if (t < cutoff || t > now.getTime() + 60 * 60 * 1000) continue
    const cur = lead.get(i.source)
    if (!cur || i.publishedAt > cur.publishedAt) lead.set(i.source, i)
  }
  const rank = (s: string) => {
    const i = sourceOrder.indexOf(s)
    return i < 0 ? sourceOrder.length : i
  }
  return [...lead.values()].sort((a, b) => rank(a.source) - rank(b.source))
}

/**
 * News for a new snapshot: the fresh headlines when there are any, else the
 * stored copy while it is under a day old (not due yet, or every feed failed).
 * `fetched` is null when no fetch ran.
 */
export function chooseNews(input: {
  stored: ScreenNews | null
  now: Date
  fetched: ScreenNewsItem[] | null
  sourceOrder: readonly string[]
}): ScreenNews | null {
  const { stored, now } = input
  if (input.fetched) {
    const fresh = pickNews(input.fetched, now, input.sourceOrder)
    if (fresh.length > 0) {
      // A publisher whose feed failed this time keeps its stored story (still under 72 hours).
      const have = new Set(fresh.map((i) => i.source))
      const kept = stored ? pickNews(stored.items.filter((i) => !have.has(i.source)), now, input.sourceOrder) : []
      return { fetchedAt: now.toISOString(), items: pickNews([...fresh, ...kept], now, input.sourceOrder) }
    }
  }
  return stored && now.getTime() - Date.parse(stored.fetchedAt) < NEWS_KEEP_MS ? stored : null
}

/** True when the stored news is old enough to fetch again. */
export function newsIsDue(stored: ScreenNews | null, now: Date): boolean {
  return !stored || now.getTime() - Date.parse(stored.fetchedAt) >= NEWS_REFRESH_MS
}
