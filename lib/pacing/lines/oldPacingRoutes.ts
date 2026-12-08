/**
 * Where each retired Pacing view now lives (Q151, Q156). Old links keep
 * their query (filters, view day, an open campaign) and gain a Channel filter.
 */
export const OLD_PACING_ROUTES = {
  portfolio: { to: "/pacing/campaigns" },
  overview: { to: "/pacing/lines" },
  search: { to: "/pacing/lines", media: ["search"] },
  social: { to: "/pacing/lines", media: ["social"] },
  programmatic: { to: "/pacing/lines", media: ["display", "video", "audio", "bvod", "ooh"] },
  "ad-serving": { to: "/pacing/lines", media: ["display", "video", "audio", "bvod"] },
  direct: { to: "/pacing/lines", media: ["direct"] },
  orphans: { to: "/pacing/data-issues" },
} as const satisfies Record<string, { to: string; media?: readonly string[] }>

export type OldPacingRoute = keyof typeof OLD_PACING_ROUTES

export function oldPacingRedirect(
  from: OldPacingRoute,
  searchParams: Record<string, string | string[] | undefined>,
): string {
  const route: { to: string; media?: readonly string[] } = OLD_PACING_ROUTES[from]
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    for (const v of Array.isArray(value) ? value : value == null ? [] : [value]) params.append(key, v)
  }
  // The toolbar writes media as one comma list; an old link's own choice wins.
  if (route.media && !params.get("media")) params.set("media", route.media.join(","))
  const qs = params.toString()
  return qs ? `${route.to}?${qs}` : route.to
}
