/**
 * Codex phase 4 one search (switch codex_search_all): SharePoint and OneDrive
 * files through the session person's own Microsoft 365 sign-in.
 */
import "server-only"

import { getGraphAccessToken } from "@/lib/codex/m365Token"
import type { CodexSearchGroup, CodexSearchLinkHit } from "@/lib/codex/search"
import { M365_FEATURE_SCOPES } from "@/lib/m365/delegatedAuth"
import { searchDriveItems } from "@/lib/m365/graphItems"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"

export type FileSearchOutcome = { group: CodexSearchGroup<CodexSearchLinkHit> } | { connect_url: string } | null

const graphTransport = createFetchGraphTransport()

/**
 * SharePoint and OneDrive files through the session person's own token
 * (getGraphAccessToken reads the session; nobody else's token is possible).
 * Not connected or no search consent: a Connect link. Not set up, or
 * Microsoft fails: null (the group is left out, search still answers).
 */
export async function searchFiles(request: Request, q: string, limit: number): Promise<FileSearchOutcome> {
  const token = await getGraphAccessToken(request, [M365_FEATURE_SCOPES.search])
  if (!token.ok) {
    return token.reason === "not_connected" || token.reason === "consent_needed" || token.reason === "reconnect"
      ? { connect_url: "/api/codex/m365/connect?feature=search" }
      : null
  }
  try {
    const found = await searchDriveItems(graphTransport, token.accessToken, q, limit + 1)
    const items = found.items.map((f) => ({ id: f.web_url, title: f.name, snippet: f.snippet, href: f.web_url, external: true }))
    return { group: { items: items.slice(0, limit), more: found.more || items.length > limit } }
  } catch (error) {
    console.error("Codex file search failed:", error instanceof Error ? error.message : "unknown")
    return null
  }
}
