import { NextResponse } from "next/server"
import { isFeatureOn } from "@/lib/features/server"
import { codexSearchLimit, normaliseCodexSearchQuery } from "@/lib/codex/search"
import { searchCodex } from "@/lib/codex/searchRepo"
import { searchScopeItems } from "@/lib/codex/scopeSearch"
import { searchBillingRecords, searchClients, searchPlans } from "@/lib/codex/searchAll"
import { searchFiles } from "@/lib/codex/searchFiles"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export const runtime = "nodejs"

/**
 * GET /api/codex/search?q=&limit= (F8). Tasks (title, MBA, description,
 * comments), Inbox items waiting for a decision and meetings; with
 * codex_notes on (phase 3), notes, decisions and thread messages too. With
 * codex_search_all on (phase 4), clients, MBAs and plans, billing records
 * (admins only, as billing is) and the person's SharePoint files (their own
 * Microsoft 365 sign-in; a Connect link when it isn't usable).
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
    const [results, notes, all] = await Promise.all([
      searchCodex(q, limit, undefined, sessionEmail(auth.session)),
      isFeatureOn("codex_notes").then((on) => (on ? searchScopeItems(q, limit) : undefined)),
      isFeatureOn("codex_search_all").then(async (on) => {
        if (!on) return {}
        const [clients, plans, billing, files] = await Promise.all([
          searchClients(q, limit),
          searchPlans(q, limit),
          auth.roles.includes("admin") ? searchBillingRecords(q, limit) : undefined,
          searchFiles(request, q, limit),
        ])
        return {
          clients,
          plans,
          ...(billing ? { billing } : {}),
          ...(files && "group" in files ? { files: files.group } : {}),
          ...(files && "connect_url" in files ? { files_connect_url: files.connect_url } : {}),
        }
      }),
    ])
    return NextResponse.json({ ...results, ...(notes ? { notes } : {}), ...all })
  } catch (error) {
    console.error("Codex search failed:", error)
    return jsonError(500, "search_failed", "Search failed. Try again.")
  }
}
