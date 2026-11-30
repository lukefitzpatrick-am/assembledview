import { NextResponse } from "next/server"
import { isFeatureOn } from "@/lib/features/server"
import { codexSearchLimit, normaliseCodexSearchQuery } from "@/lib/codex/search"
import { searchCodex } from "@/lib/codex/searchRepo"
import { searchScopeItems } from "@/lib/codex/scopeSearch"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export const runtime = "nodejs"

/**
 * GET /api/codex/search?q=&limit= (F8). Tasks (title, MBA, description,
 * comments), Inbox items waiting for a decision and meetings; with
 * codex_notes on (phase 3), notes, decisions and thread messages too.
 * Gates: codex_v2 off 404, codex_search off 404, no session 401, not staff
 * 403. Staff see what the lists show (decision 52: internal meetings too).
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_search"))) return jsonError(404, "not_found")

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  const url = new URL(request.url)
  const q = normaliseCodexSearchQuery(url.searchParams.get("q"))
  if (!q) return jsonError(400, "query_too_short", "Type at least 2 characters to search")

  try {
    const limit = codexSearchLimit(url.searchParams.get("limit"))
    const [results, notes] = await Promise.all([
      searchCodex(q, limit, undefined, sessionEmail(auth.session)),
      isFeatureOn("codex_notes").then((on) => (on ? searchScopeItems(q, limit) : undefined)),
    ])
    return NextResponse.json(notes ? { ...results, notes } : results)
  } catch (error) {
    console.error("Codex search failed:", error)
    return jsonError(500, "search_failed", "Search failed. Try again.")
  }
}
