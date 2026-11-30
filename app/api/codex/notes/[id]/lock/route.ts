import { NextResponse } from "next/server"
import { lockNote } from "@/lib/codex/notesRepo"
import { requireCodexInternalAccess, sessionEmail } from "../../../_shared"
import { jsonError, NOTE_FAILURE_STATUS, notesSwitchGuard, parseId, readObject } from "../../_gate"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * POST /api/codex/notes/[id]/lock `{ action: "take" | "release" }` (phase 3,
 * switch codex_notes): take or renew the one-editor lock for 2 minutes, or
 * let go of it. 409 with the editor's name when someone else holds it.
 */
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
  const action = body?.action
  if (action !== "take" && action !== "release") return jsonError(400, "bad_request", "action is take or release.")
  try {
    const result = await lockNote(id, actor, action)
    if (!result.ok) return NextResponse.json({ error: result.reason, message: result.message, holder_name: result.holder_name ?? null }, { status: NOTE_FAILURE_STATUS[result.reason] ?? 409 })
    return NextResponse.json(result)
  } catch (error) {
    console.error("Codex note lock failed:", error)
    return jsonError(500, "note_failed", "The note could not be opened for editing. Try again.")
  }
}
