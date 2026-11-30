import { NextResponse } from "next/server"
import { unresolvedMentionMessage } from "@/lib/codex/mentions"
import { isNoteTemplateKey, NOTE_TEMPLATES, parseNoteBody, parseNoteTitle, parseScope } from "@/lib/codex/notes"
import { createNote, listNotes } from "@/lib/codex/notesRepo"
import { requireCodexInternalAccess, sessionEmail } from "../_shared"
import { jsonError, mentionOptions, NOTE_FAILURE_STATUS, notesSwitchGuard, readObject } from "./_gate"

export const runtime = "nodejs"

/**
 * GET /api/codex/notes?kind=client|mba&ref= (phase 3, switch codex_notes):
 * the notes on one client or MBA, newest first, with who is editing each.
 * POST: a new note `{ title?, template?: brief|wrap|call, body? }`, owned by
 * the session; a template gives the starting title and body.
 */
export async function GET(request: Request) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const params = new URL(request.url).searchParams
  const scope = parseScope(params.get("kind"), params.get("ref"))
  if (!scope) return jsonError(400, "invalid_target", "Give kind client or mba and a ref.")
  try {
    return NextResponse.json({ items: await listNotes(scope) })
  } catch (error) {
    console.error("Codex notes list failed:", error)
    return jsonError(500, "notes_failed", "Notes could not load. Try again.")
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
  const body = await readObject(request)
  if (!body) return jsonError(400, "bad_request", "Expected an object body.")
  if (body.template != null && !isNoteTemplateKey(body.template)) return jsonError(400, "invalid_template", "Template is brief, wrap or call.")
  const template = isNoteTemplateKey(body.template) ? NOTE_TEMPLATES[body.template] : null
  const title = parseNoteTitle(body.title ?? template?.title ?? "")
  if (!title) return jsonError(400, "invalid_title", "Give a title of up to 200 characters.")
  const text = parseNoteBody(body.body ?? template?.body ?? "")
  if (text == null) return jsonError(400, "invalid_body", "A note is up to 100,000 characters.")
  try {
    const result = await createNote(scope, { title, body: text, actor, ...(await mentionOptions()) })
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json({ note: result.note, unresolved_mentions: result.unresolved.map((u) => ({ ...u, message: unresolvedMentionMessage(u) })) }, { status: 201 })
  } catch (error) {
    console.error("Codex note create failed:", error)
    return jsonError(500, "note_failed", "The note was not saved. Try again.")
  }
}
