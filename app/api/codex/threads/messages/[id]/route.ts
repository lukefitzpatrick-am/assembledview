import { NextResponse } from "next/server"
import { unresolvedMentionMessage } from "@/lib/codex/mentions"
import { parseMessageBody } from "@/lib/codex/notes"
import { deleteMessage, editMessage } from "@/lib/codex/threadsRepo"
import { requireCodexInternalAccess, sessionEmail } from "../../../_shared"
import { jsonError, mentionOptions, NOTE_FAILURE_STATUS, notesSwitchGuard, parseId, readObject } from "../../../notes/_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * PATCH `{ body }` and DELETE /api/codex/threads/messages/[id] (phase 3,
 * switch codex_notes): only the author changes or removes their message;
 * the activity log keeps the change.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const actor = sessionEmail(auth.session)
  if (!actor) return jsonError(401, "unauthorised")
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Message id is required.")
  const text = parseMessageBody((await readObject(request))?.body)
  if (!text) return jsonError(400, "invalid_body", "Write a message of up to 10,000 characters.")
  try {
    const result = await editMessage(id, { body: text, actor, ...(await mentionOptions()) })
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json({ ...result.message, unresolved_mentions: result.unresolved.map((u) => ({ ...u, message: unresolvedMentionMessage(u) })) })
  } catch (error) {
    console.error("Codex thread edit failed:", error)
    return jsonError(500, "thread_failed", "The message was not changed. Try again.")
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const actor = sessionEmail(auth.session)
  if (!actor) return jsonError(401, "unauthorised")
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Message id is required.")
  try {
    const result = await deleteMessage(id, actor)
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json({ deleted: true })
  } catch (error) {
    console.error("Codex thread delete failed:", error)
    return jsonError(500, "thread_failed", "The message was not removed. Try again.")
  }
}
