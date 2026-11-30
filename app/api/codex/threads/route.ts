import { NextResponse } from "next/server"
import { unresolvedMentionMessage } from "@/lib/codex/mentions"
import { parseMessageBody, parseScope } from "@/lib/codex/notes"
import { postMessage, readThread } from "@/lib/codex/threadsRepo"
import { requireCodexInternalAccess, sessionEmail } from "../_shared"
import { jsonError, mentionOptions, NOTE_FAILURE_STATUS, notesSwitchGuard, parseId, readObject, sessionName } from "../notes/_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/threads?kind=client|mba&ref=[&before=<id>] (phase 3, switch
 * codex_notes): the client's or MBA's one thread, 50 messages a page, with
 * whether the viewer follows it. POST `{ body }` adds a message; @mentions
 * are parsed here, and the people mentioned and the followers are told.
 */
export async function GET(request: Request) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const viewer = sessionEmail(auth.session)
  if (!viewer) return jsonError(401, "unauthorised")
  const params = new URL(request.url).searchParams
  const scope = parseScope(params.get("kind"), params.get("ref"))
  if (!scope) return jsonError(400, "invalid_target", "Give kind client or mba and a ref.")
  const beforeRaw = params.get("before")
  const before = beforeRaw == null ? undefined : parseId(beforeRaw)
  if (before === null) return jsonError(400, "bad_request", "before must be a message id.")
  try {
    return NextResponse.json(await readThread(scope, viewer, { beforeId: before }))
  } catch (error) {
    console.error("Codex thread read failed:", error)
    return jsonError(500, "thread_failed", "The thread could not load. Try again.")
  }
}

export async function POST(request: Request) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const actor = sessionEmail(auth.session)
  if (!actor) return jsonError(401, "unauthorised")
  const params = new URL(request.url).searchParams
  const scope = parseScope(params.get("kind"), params.get("ref"))
  if (!scope) return jsonError(400, "invalid_target", "Give kind client or mba and a ref.")
  const text = parseMessageBody((await readObject(request))?.body)
  if (!text) return jsonError(400, "invalid_body", "Write a message of up to 10,000 characters.")
  try {
    const result = await postMessage(scope, { body: text, actor, authorName: sessionName(auth.session), ...(await mentionOptions()) })
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json(
      { ...result.message, unresolved_mentions: result.unresolved.map((u) => ({ ...u, message: unresolvedMentionMessage(u) })) },
      { status: 201 },
    )
  } catch (error) {
    console.error("Codex thread post failed:", error)
    return jsonError(500, "thread_failed", "The message was not sent. Try again.")
  }
}
