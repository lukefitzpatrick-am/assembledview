import { NextResponse } from "next/server"
import { parseLinkTarget } from "@/lib/codex/links"
import { isHiddenTaskTarget, listTasksLinkedTo } from "@/lib/codex/linksRepo"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"
import { linksErrorResponse } from "./_gate"

export const runtime = "nodejs"

/**
 * GET `?kind=mba&ref=PENFOLD020`: the live tasks linked to a target that the
 * viewer can see (backlinks), newest link first, up to 100. Kinds: client,
 * mba, line, billing, meeting, task.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_links"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const params = new URL(request.url).searchParams
  const target = parseLinkTarget(params.get("kind"), params.get("ref"))
  if (!target || target.kind === "url") return jsonError(400, "invalid_target", "Give a kind and ref to look up.")
  try {
    // A task you can't see is answered as having no links (no hint that it exists).
    if (await isHiddenTaskTarget(target.kind, target.ref, email)) return NextResponse.json({ items: [] })
    const items = await listTasksLinkedTo(target.kind, target.ref, email)
    return NextResponse.json({ items })
  } catch (error) {
    return linksErrorResponse(error, "backlinks")
  }
}
