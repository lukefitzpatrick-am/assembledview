/**
 * The Web & search tab is always on (the web_search switch is retired). A
 * client sees the tab only once their report has been saved and published
 * (lib/webReport/visibility.ts).
 */

import "server-only"

/** The web_search switch is retired: always on (C-721 tidies the callers). */
export async function isWebSearchFlagOn(_env: Record<string, string | undefined> = process.env): Promise<boolean> {
  return true
}

/**
 * True when FEATURE_WEB_SEARCH alone should turn this request away (404).
 * Only clients: admins see the page and API whatever the switch says.
 */
export function webSearchFlagBlocks(input: { isAdmin: boolean; flagOn: boolean }): boolean {
  return !input.flagOn && !input.isAdmin
}
