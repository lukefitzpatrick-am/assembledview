import { NextResponse } from "next/server"
import { parseLinkInput, LINKS_PER_ITEM_MAX } from "@/lib/codex/links"
import { addTaskLink, listTaskLinks } from "@/lib/codex/linksRepo"
import { isFeatureOn } from "@/lib/features/server"
import {
  codexFlagGuard,
  hiddenTaskGuard,
  jsonError,
  requireCodexInternalAccess,
  sessionEmail,
  writeFailureResponse,
} from "../../../_shared"
import { linkRouteId, linksErrorResponse } from "../../../links/_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/** GET: the task's links. 404 when the task is missing, deleted or in a project the viewer can't see. */
export async function GET(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_links"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const hidden = await hiddenTaskGuard(context, auth.session)
  if (hidden) return hidden
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const taskId = linkRouteId((await context.params).id)
  if (taskId == null) return jsonError(400, "bad_request", "Task id is required.")
  try {
    const items = await listTaskLinks(taskId, email)
    if (items == null) return jsonError(404, "not_found")
    return NextResponse.json({ items })
  } catch (error) {
    return linksErrorResponse(error, "list")
  }
}

/** POST `{ kind, ref, label? }`: link the task to a target that exists. The author is the session. */
export async function POST(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_links"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const hidden = await hiddenTaskGuard(context, auth.session)
  if (hidden) return hidden
  const email = sessionEmail(auth.session)
  if (!email) return jsonError(401, "unauthorised")
  const taskId = linkRouteId((await context.params).id)
  if (taskId == null) return jsonError(400, "bad_request", "Task id is required.")
  const parsed = parseLinkInput(await request.json().catch(() => null))
  if (!parsed.ok) return jsonError(400, parsed.error, parsed.message)
  try {
    const result = await addTaskLink(taskId, parsed.value, email)
    if (result.ok) return NextResponse.json(result.link, { status: result.created ? 201 : 200 })
    switch (result.reason) {
      case "task_not_found":
        return jsonError(404, "not_found")
      case "target_not_found":
        return jsonError(404, "target_not_found", "Nothing to link: that target was not found.")
      case "self_link":
        return jsonError(400, "self_link", "A task can't link to itself.")
      case "limit":
        return jsonError(409, "links_limit", `A task keeps up to ${LINKS_PER_ITEM_MAX} links. Remove one first.`)
    }
  } catch (error) {
    return writeFailureResponse(error, "Codex link add failed:", "Failed to add link")
  }
}
