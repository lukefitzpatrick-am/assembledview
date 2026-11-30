import { NextResponse } from "next/server"
import { isM365LinkKind, parseLinkInput, LINKS_PER_ITEM_MAX, type LinkInput } from "@/lib/codex/links"
import { prepareM365Link } from "@/lib/codex/m365Links"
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
    const items = await listTaskLinks(taskId, email, undefined, { m365: await isFeatureOn("codex_m365") })
    if (items == null) return jsonError(404, "not_found")
    return NextResponse.json({ items })
  } catch (error) {
    return linksErrorResponse(error, "list")
  }
}

/**
 * POST `{ kind, ref, label? }`: link the task to a target that exists. The
 * author (and, for a Microsoft 365 item, the owner) is the session. With
 * codex_m365 on, m365_mail, m365_file and m365_message are checked against
 * Microsoft first (an email must be in the person's own mailbox).
 */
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
  const m365 = await isFeatureOn("codex_m365")
  const parsed = parseLinkInput(await request.json().catch(() => null), { m365 })
  if (!parsed.ok) return jsonError(400, parsed.error, parsed.message)
  try {
    let input: LinkInput = parsed.value
    if (isM365LinkKind(input.kind)) {
      const prepared = await prepareM365Link(request, input.kind, input.ref, input.label)
      if (!prepared.ok) {
        const { status, error, message, connect_url } = prepared
        return NextResponse.json(connect_url ? { error, message, connect_url } : { error, message }, { status })
      }
      input = { kind: prepared.kind, ref: prepared.ref, label: prepared.label }
    }
    const result = await addTaskLink(taskId, input, email)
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
