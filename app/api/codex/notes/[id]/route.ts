import { NextResponse } from "next/server"
import { unresolvedMentionMessage } from "@/lib/codex/mentions"
import { parseNoteBody, parseNoteTitle } from "@/lib/codex/notes"
import { deleteNote, getNote, saveNote } from "@/lib/codex/notesRepo"
import { requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { jsonError, mentionOptions, NOTE_FAILURE_STATUS, notesSwitchGuard, parseId, readObject } from "../_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * GET /api/codex/notes/[id][?version=n] (phase 3, switch codex_notes): the
 * note, one version's text (the current one by default), its history and
 * the MBAs it links to. PUT `{ title, body, base_version }` saves a new
 * version (needs the edit lock, refused when base_version is stale). DELETE
 * soft-deletes (owner or admin).
 */
export async function GET(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Note id is required.")
  const v = new URL(request.url).searchParams.get("version")
  const version = v == null ? undefined : parseId(v)
  if (version === null) return jsonError(400, "bad_request", "version must be a number.")
  try {
    const result = await getNote(id, { version })
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 404, result.reason, result.message)
    return NextResponse.json(result.note)
  } catch (error) {
    console.error("Codex note read failed:", error)
    return jsonError(500, "note_failed", "The note could not load. Try again.")
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const gate = await notesSwitchGuard()
  if (gate) return gate
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const actor = sessionEmail(auth.session)
  if (!actor) return jsonError(401, "unauthorised")
  const id = parseId((await context.params).id)
  if (id == null) return jsonError(400, "bad_request", "Note id is required.")
  const body = await readObject(request)
  if (!body) return jsonError(400, "bad_request", "Expected an object body.")
  const title = parseNoteTitle(body.title)
  if (!title) return jsonError(400, "invalid_title", "Give a title of up to 200 characters.")
  const text = parseNoteBody(body.body)
  if (text == null) return jsonError(400, "invalid_body", "A note is up to 100,000 characters.")
  const baseVersion = typeof body.base_version === "number" && Number.isSafeInteger(body.base_version) && body.base_version > 0 ? body.base_version : null
  if (baseVersion == null) return jsonError(400, "bad_request", "base_version is required.")
  try {
    const result = await saveNote(id, { title, body: text, baseVersion, actor, ...(await mentionOptions()) })
    if (!result.ok) return NextResponse.json({ error: result.reason, message: result.message, holder_name: result.holder_name ?? null }, { status: NOTE_FAILURE_STATUS[result.reason] ?? 409 })
    return NextResponse.json({ note: result.note, version: result.version, mbas: result.mbas, unresolved_mentions: result.unresolved.map((u) => ({ ...u, message: unresolvedMentionMessage(u) })) })
  } catch (error) {
    console.error("Codex note save failed:", error)
    return jsonError(500, "note_failed", "The note was not saved. Try again.")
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
  if (id == null) return jsonError(400, "bad_request", "Note id is required.")
  try {
    const result = await deleteNote(id, actor, auth.roles.includes("admin"))
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json({ deleted: true })
  } catch (error) {
    console.error("Codex note delete failed:", error)
    return jsonError(500, "note_failed", "The note was not deleted. Try again.")
  }
}
