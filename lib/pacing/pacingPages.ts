/** Pacing pages counted for Q161 (`pacing_page_opens.page`). Client-safe. */
const PACING_PAGES = ["today", "lines", "line", "campaigns", "data-issues", "relabels"] as const
export type PacingPage = (typeof PACING_PAGES)[number]

export function isPacingPage(value: unknown): value is PacingPage {
  return typeof value === "string" && (PACING_PAGES as readonly string[]).includes(value)
}

/** The counted page for a path under /pacing, or null for one we do not count. */
export function pacingPageFromPath(pathname: string): PacingPage | null {
  const parts = pathname.split("?")[0]!.split("/").filter(Boolean)
  if (parts[0] !== "pacing") return null
  if (parts[1] === "admin" && parts[2] === "relabels") return "relabels"
  return isPacingPage(parts[1]) ? parts[1] : null
}
