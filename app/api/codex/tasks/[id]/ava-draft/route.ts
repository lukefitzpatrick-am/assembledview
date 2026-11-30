import { NextResponse } from "next/server"

import { AVA_DRAFT_KINDS, draftTaskUpdate, type AvaDraftKind } from "@/lib/codex/avaDraft"
import { isFeatureOn } from "@/lib/features/server"
import { getUserClientSlugs, getUserMbaNumbers } from "@/lib/rbac"
import { codexFlagGuard, hiddenTaskGuard, jsonError, requireCodexInternalAccess, sessionEmail, writeFailureResponse } from "../../../_shared"

export const runtime = "nodejs"
export const maxDuration = 120

type RouteContext = { params: Promise<{ id: string }> }

const REFUSAL = {
  not_found: [404, "Task not found."],
  cap_reached: [409, "AVA has used this month's A$150 for Tasks. Drafts are back on the 1st."],
  internal_meeting: [409, "This task came from an internal meeting, so AVA can't read it."],
  empty: [502, "AVA didn't write a draft. Try again."],
} as const

/**
 * POST /api/codex/tasks/[id]/ava-draft { kind?: update|summary|recommendation }
 * (Codex phase 4, P4-D2). Gates: codex_v2 off 404, codex_ava_drafts off 404,
 * no session 401, not staff 403, a task the person can't see 404. The draft
 * comes back to the caller only; nothing is saved but the call's cost.
 */
export async function POST(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_ava_drafts"))) return jsonError(404, "not_found")

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const hidden = await hiddenTaskGuard(context, auth.session)
  if (hidden) return hidden
  const viewer = sessionEmail(auth.session)
  if (!viewer) return jsonError(401, "unauthorised")

  const taskId = Number((await context.params).id)
  if (!Number.isSafeInteger(taskId) || taskId < 1) return jsonError(400, "bad_request", "Task id is required.")
  const body = (await request.json().catch(() => ({}))) as { kind?: unknown }
  const kind: AvaDraftKind = (AVA_DRAFT_KINDS as readonly unknown[]).includes(body?.kind) ? (body.kind as AvaDraftKind) : "update"

  try {
    const out = await draftTaskUpdate({
      taskId,
      viewerEmail: viewer,
      userSub: auth.session.user?.sub,
      kind,
      access: { roles: [...auth.roles], clientSlugs: getUserClientSlugs(auth.session.user), mbaNumbers: getUserMbaNumbers(auth.session.user) },
    })
    if (!out.ok) {
      const [status, message] = REFUSAL[out.reason]
      return jsonError(status, out.reason, message)
    }
    return NextResponse.json({ draft: out.draft, cost_aud: out.cost_aud })
  } catch (error) {
    return writeFailureResponse(error, "Codex AVA draft failed:", "AVA couldn't write a draft. Try again.")
  }
}
