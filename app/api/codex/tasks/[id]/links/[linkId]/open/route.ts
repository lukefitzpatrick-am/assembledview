import { NextResponse } from "next/server"
import { getTaskLink } from "@/lib/codex/linksRepo"
import { isOwnerOnly, m365OpenUrl } from "@/lib/codex/m365Links"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, hiddenTaskGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../../../../../_shared"
import { linkRouteId, linksErrorResponse } from "../../../../../links/_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string; linkId: string }> }

/**
 * GET /api/codex/tasks/[id]/links/[linkId]/open (phase 2, switches
 * codex_links and codex_m365): `{ url }` where a Microsoft 365 link opens
 * now. An email and a personal OneDrive file open only for their owner
 * (403 for anyone else); a client site file for anyone who can see the
 * task; a Teams message is its own address.
 */
export async function GET(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_links")) || !(await isFeatureOn("codex_m365"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const hidden = await hiddenTaskGuard(context, auth.session)
  if (hidden) return hidden
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const { id, linkId: rawLinkId } = await context.params
  const taskId = linkRouteId(id)
  const linkId = linkRouteId(rawLinkId)
  if (taskId == null || linkId == null) return jsonError(400, "bad_request", "Task and link ids are required.")
  try {
    const link = await getTaskLink(taskId, linkId, email)
    if (!link || !link.to_kind.startsWith("m365_")) return jsonError(404, "not_found")
    if (isOwnerOnly(link) && link.owner_email !== email) {
      return jsonError(403, "private", "Only the person who linked it can open it.")
    }
    const opened = await m365OpenUrl(request, link, email)
    if (opened.ok) return NextResponse.json({ url: opened.url })
    const { status, error, message, connect_url } = opened
    return NextResponse.json(connect_url ? { error, message, connect_url } : { error, message }, { status })
  } catch (error) {
    return linksErrorResponse(error, "open")
  }
}
