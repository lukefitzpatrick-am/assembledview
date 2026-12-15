/**
 * Plain words for a Roz change (Luke, 14 Dec: "plain text descriptions of
 * the changes for people to read, not just the technical changes"). Pure,
 * so the page, the email and AVA can share it. Scanned values are quoted as
 * plain text; the caller renders them escaped.
 */

export type DescribeInput = {
  field: string
  before?: unknown
  after?: unknown
  diff?: { lines?: string[]; total?: number } | null
  /** Pages in the group; a grouped address change is told by site, not page. */
  pages?: number
}

/** Kinds of change people filter by (Luke 15 Dec), in the order the filter lists them. */
export const CHANGE_KINDS = [
  { id: "search", label: "Search engine settings", checks: "The main address the page gives Google (canonical), noindex, robots.txt, language versions and structured data." },
  { id: "titles", label: "Titles and headings", checks: "The page title, description, main heading, and the title and image used when the page is shared." },
  { id: "tracking", label: "Tracking tags", checks: "Google Tag Manager, Google Analytics, Google Ads, Meta, TikTok, LinkedIn, Hotjar and Klaviyo tags, and scripts from other companies." },
  { id: "errors", label: "Errors and redirects", checks: "Pages that fail to load, return an error, or send visitors somewhere else." },
  { id: "sitemap", label: "Sitemap", checks: "Pages added to or taken out of the site's page list for Google." },
  { id: "copy", label: "Page copy", checks: "The words on the page (can be switched off per site)." },
  { id: "look", label: "Look and layout", checks: "Sections, images and styling (can be switched off per site)." },
] as const

export type ChangeKind = (typeof CHANGE_KINDS)[number]["id"]

export function changeKind(field: string): ChangeKind {
  if (field.startsWith("tracking:") || field === "script_hosts") return "tracking"
  switch (field) {
    case "canonical":
    case "robots_meta":
    case "x_robots":
    case "robots_txt":
    case "hreflang":
    case "schema_types":
      return "search"
    case "title":
    case "h1":
    case "meta_description":
    case "og_title":
    case "og_image":
      return "titles"
    case "status":
    case "page_failed":
    case "page_recovered":
    case "final_url":
      return "errors"
    case "sitemap_added":
    case "sitemap_removed":
      return "sitemap"
    case "page_text":
      return "copy"
    default:
      return "look"
  }
}

/** The host of an address, without www., or null. */
function hostOf(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null
  try {
    return new URL(v).host.toLowerCase().replace(/^www\./, "")
  } catch {
    return null
  }
}

const TRACKING_NAMES: Record<string, string> = {
  gtm: "Google Tag Manager container",
  ga4: "Google Analytics 4 tag",
  google_ads: "Google Ads tag",
  universal_analytics: "old Universal Analytics tag",
  meta_pixel: "Meta pixel",
  tiktok_pixel: "TikTok pixel",
  linkedin_partner: "LinkedIn Insight tag",
  hotjar: "Hotjar tag",
  klaviyo: "Klaviyo tag",
}

const MAX = 120

function q(v: unknown): string {
  if (v === null || v === undefined || v === "") return "nothing"
  const s = typeof v === "string" ? v : JSON.stringify(v)
  return `"${s.length > MAX ? `${s.slice(0, MAX)}…` : s}"`
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])

function names(xs: string[]): string {
  const shown = xs.slice(0, 3).join(", ")
  return xs.length > 3 ? `${shown} and ${xs.length - 3} more` : shown
}

/** "added A; removed B" for lists stored as removed (before) and added (after). */
function addedRemoved(before: unknown, after: unknown): string {
  const added = list(after)
  const removed = list(before)
  return [added.length ? `added ${names(added)}` : "", removed.length ? `removed ${names(removed)}` : ""].filter(Boolean).join("; ")
}

function firstNewLine(diff: DescribeInput["diff"]): string | null {
  const line = diff?.lines?.find((l) => l.startsWith("+ ") && l.trim().length > 3)
  return line ? line.slice(2).trim() : null
}

const has = (v: unknown, re: RegExp) => typeof v === "string" && re.test(v)

export function describeChange(c: DescribeInput): string {
  const { field, before, after } = c
  if (field.startsWith("tracking:")) {
    const what = TRACKING_NAMES[field.slice("tracking:".length)] ?? "tracking tag"
    const b = list(before)
    const a = list(after)
    const removed = b.filter((x) => !a.includes(x))
    const added = a.filter((x) => !b.includes(x))
    const risk = field === "tracking:gtm" ? " Tracking and conversions on this page may have stopped." : " Reporting from this page may be affected."
    if (removed.length && added.length) return `The ${what} was swapped from ${names(removed)} to ${names(added)}.${risk}`
    if (removed.length) return `The ${what} ${names(removed)} was removed.${risk}`
    if (added.length) return `A ${what} was added: ${names(added)}.`
    return `The ${what} changed.`
  }
  switch (field) {
    case "title":
      return `The page title (the blue link in Google) changed from ${q(before)} to ${q(after)}.`
    case "meta_description":
      return `The short description Google can show under the link changed to ${q(after)}.`
    case "h1":
      return `The main heading on the page changed from ${q(list(before).join(" / ") || null)} to ${q(list(after).join(" / ") || null)}.`
    case "canonical": {
      const on = (c.pages ?? 1) > 1 ? `On ${c.pages} pages, the` : "The"
      const a = hostOf(after)
      const b = hostOf(before)
      if (a && b && a !== b) {
        return `${on} main address given to Google now points to ${a} instead of ${b}. Pages that point at another site can drop out of search.`
      }
      return (c.pages ?? 1) > 1
        ? `${on} main address given to Google changed, on the same site.`
        : `The main address the page gives Google changed from ${q(before)} to ${q(after)}.`
    }
    case "robots_meta":
    case "x_robots":
      return has(after, /noindex/i) && !has(before, /noindex/i)
        ? "The page now asks search engines not to list it (noindex). It will drop out of Google unless this is put back."
        : `The page's instructions to search engines changed from ${q(before)} to ${q(after)}.`
    case "robots_txt":
      return (c.diff?.lines ?? []).some((l) => /^\+ disallow:\s*\/\s*$/i.test(l))
        ? "The robots.txt file now blocks search engines from the whole site."
        : `The robots.txt file (the site's rules for search engines) changed${c.diff?.total ? ` on ${c.diff.total} line${c.diff.total === 1 ? "" : "s"}` : ""}.`
    case "status":
      return typeof after === "number" && after >= 400
        ? `The page now answers with error ${after}${after === 404 ? " (not found)" : ""}, so visitors and ads land on an error.`
        : `The page's response code changed from ${q(before)} to ${q(after)}.`
    case "final_url": {
      const a = hostOf(after)
      return (c.pages ?? 1) > 1
        ? `${c.pages} pages now send visitors on somewhere else${a ? `, to ${a}` : ""}.`
        : `The page now sends visitors on to ${q(after)}.`
    }
    case "page_failed":
      return `Roz could not load the page (${typeof after === "string" ? after : "no answer"}). Visitors may be seeing an error too.`
    case "page_recovered":
      return "The page loads again after failing before."
    case "hreflang":
      return "The list of language or country versions of the page changed."
    case "og_title":
      return `The title shown when the page is shared on social media changed to ${q(after)}.`
    case "og_image":
      return "The image shown when the page is shared on social media changed."
    case "schema_types":
      return `The behind-the-scenes labels Google reads (structured data) changed: ${addedRemoved(before, after) || "updated"}.`
    case "script_hosts":
      return `Scripts loaded from other companies changed: ${addedRemoved(before, after) || "updated"}.`
    case "sitemap_added":
    case "sitemap_removed": {
      const total = (after as { total?: number } | null)?.total ?? 0
      return `${total.toLocaleString("en-AU")} page${total === 1 ? " was" : "s were"} ${field === "sitemap_added" ? "added to" : "taken out of"} the site's page list for Google (sitemap).`
    }
    case "page_text": {
      const line = firstNewLine(c.diff)
      return `The words on the page changed${line ? `. New text includes ${q(line)}` : ""}.`
    }
    case "layout":
      return "The page layout changed: sections were added, moved or removed."
    case "images":
      return `The images on the page changed: ${addedRemoved(before, after) ? `${list(after).length} added, ${list(before).length} removed` : "updated"}.`
    case "inline_css":
    case "stylesheet_files":
    case "stylesheet_content":
      return "The site's styling changed. Usually a design tweak, worth a look only if the page looks broken."
    default:
      return `${field.replace(/_/g, " ")} changed.`
  }
}
