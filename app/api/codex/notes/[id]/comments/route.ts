import { NextResponse } from "next/server"
import { unresolvedMentionMessage } from "@/lib/codex/mentions"
import { parseMessageBody } from "@/lib/codex/notes"
import { createNoteComment, listNoteComments } from "@/lib/codex/notesRepo"
import { requireCodexInternalAccess, sessionEmail } from "../../../_shared"
import { jsonError, mentionOptions, NOTE_FAILURE_STATUS, notesSwitchGuard, parseId, readObject, sessionName } from "../../_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * GET and POST /api/codex/notes/[id]/comments (phase 3, switch codex_notes):
 * comments on a note, oldest first. POST `{ body }`: @mentions are parsed
 * here (never read from the body), stored and told, as task comments are.
 */
export async function GET(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Note id is required.")
  try {
    const result = await listNoteComments(id)
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 404, result.reason, result.message)
    return NextResponse.json({ items: result.items })
  } catch (error) {
    console.error("Codex note comments read failed:", error)
    return jsonError(500, "comments_failed", "Comments could not load. Try again.")
  }
}

export async function POST(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const actor = sessionEmail(auth.session)
  if (!actor) return jsonError(401, "unauthorised")
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Note id is required.")
  const body = await readObject(request)
  const text = parseMessageBody(body?.body)
  if (!text) return jsonError(400, "invalid_body", "Write a comment of up to 10,000 characters.")
  try {
    const result = await createNoteComment(id, { body: text, actor, authorName: sessionName(auth.session), ...(await mentionOptions()) })
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json(
      { ...result.comment, unresolved_mentions: result.unresolved.map((u) => ({ ...u, message: unresolvedMentionMessage(u) })) },
      { status: 201 },
    )
  } catch (error) {
    console.error("Codex note comment failed:", error)
    return jsonError(500, "comment_failed", "The comment was not saved. Try again.")
  }
}
