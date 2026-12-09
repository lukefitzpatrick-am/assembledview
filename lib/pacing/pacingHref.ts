import type { PacingFiltersSnapshot } from "@/lib/pacing/pacingFilters"

/** URL keys the Pacing toolbar owns. Any other key on a Pacing URL (?mba, ?line) is the page's own. */
const FILTER_KEYS = ["clients", "media", "status", "asOf", "q"] as const

/**
 * The toolbar's filters as URL params, keeping the page's own params from
 * `keep` (so ?mba= on the line page and ?line= on the campaign overview
 * survive the toolbar's URL sync).
 */
export function buildPacingSearchParams(f: PacingFiltersSnapshot, keep?: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(keep)
  for (const key of FILTER_KEYS) p.delete(key)
  if (f.client_ids.length > 0) p.set("clients", f.client_ids.join(","))
  if (f.media_types.length > 0) p.set("media", f.media_types.join(","))
  if (f.statuses.length > 0) p.set("status", f.statuses.join(","))
  p.set("asOf", f.as_of_date)
  if (f.search.trim()) p.set("q", f.search.trim())
  return p
}

/**
 * A Pacing link that carries the current filters, so moving between views
 * keeps the client, channel, search and day picked. Without them the toolbar
 * would read the bare URL as "defaults" and drop the filters.
 */
export function pacingHref(path: string, f: PacingFiltersSnapshot, own?: Record<string, string>): string {
  const [base, query] = path.split("?")
  const keep = new URLSearchParams(query)
  for (const [key, value] of Object.entries(own ?? {})) keep.set(key, value)
  // Own params first: the toolbar's sync rebuilds in that order, so it never rewrites the URL.
  return `${base}?${buildPacingSearchParams(f, keep)}`
}
