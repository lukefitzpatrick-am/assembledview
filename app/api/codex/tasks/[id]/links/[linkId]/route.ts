import { NextResponse } from "next/server"
import { removeTaskLink } from "@/lib/codex/linksRepo"
import { isFeatureOn } from "@/lib/features/server"
import {
  codexFlagGuard,
  hiddenTaskGuard,
  jsonError,
  requireCodexInternalAccess,
  sessionEmail,
  writeFailureResponse,
} from "../../../../_shared"
import { linkRouteId } from "../../../../links/_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string; linkId: string }> }

/** DELETE: remove one of the task's links. */
export async function DELETE(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_links"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const hidden = await hiddenTaskGuard(context, auth.session)
  if (hidden) return hidden
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const params = await context.params
  const taskId = linkRouteId(params.id)
  const linkId = linkRouteId(params.linkId)
  if (taskId == null || linkId == null) return jsonError(400, "bad_request", "Task and link ids are required.")
  try {
    const result = await removeTaskLink(taskId, linkId, email)
    if (!result.ok) return jsonError(404, "not_found")
    return NextResponse.json({ ok: true })
  } catch (error) {
    return writeFailureResponse(error, "Codex link remove failed:", "Failed to remove link")
  }
}
