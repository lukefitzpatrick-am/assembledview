import { NextResponse } from "next/server"
import { parseScope } from "@/lib/codex/notes"
import { setThreadFollow } from "@/lib/codex/threadsRepo"
import { requireCodexInternalAccess, sessionEmail } from "../../_shared"
import { jsonError, NOTE_FAILURE_STATUS, notesSwitchGuard, readObject } from "../../notes/_gate"

export const runtime = "nodejs"

/** POST /api/codex/threads/follow?kind=&ref= `{ follow: boolean }` (phase 3, switch codex_notes): follow or unfollow the thread. */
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
  const on = (await readObject(request))?.follow
  if (typeof on !== "boolean") return jsonError(400, "bad_request", "follow is true or false.")
  try {
    const result = await setThreadFollow(scope, actor, on)
    if (!result.ok) return jsonError(NOTE_FAILURE_STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json({ following: result.following })
  } catch (error) {
    console.error("Codex thread follow failed:", error)
    return jsonError(500, "thread_failed", "Follow did not change. Try again.")
  }
}
