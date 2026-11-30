import { NextResponse } from "next/server"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { createDecision, listDecisions } from "@/lib/codex/decisionsRepo"
import { parseDecisionInput, parseScope } from "@/lib/codex/notes"
import { requireCodexInternalAccess, sessionEmail } from "../_shared"
import { jsonError, notesSwitchGuard, readObject } from "../notes/_gate"

export const runtime = "nodejs"

const STATUS: Record<string, number> = { scope_not_found: 404, invalid_plan_version: 400, invalid_supersedes: 400, already_superseded: 409 }

/**
 * GET /api/codex/decisions?kind=client|mba&ref= (phase 3, switch codex_notes):
 * every decision on the client or MBA, newest first, superseded ones marked.
 * POST `{ question, options?, choice, rationale?, decided_by_email?,
 * decided_on?, plan_version_id?, supersedes_id? }` records one. There is no
 * PATCH or DELETE: a decision is never changed; a later one supersedes it.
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
    return NextResponse.json({ items: await listDecisions(scope) })
  } catch (error) {
    console.error("Codex decisions list failed:", error)
    return jsonError(500, "decisions_failed", "Decisions could not load. Try again.")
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
  const parsed = parseDecisionInput(await readObject(request), actor.toLowerCase(), getMelbourneTodayISO())
  if (!parsed.ok) return jsonError(400, "invalid_decision", parsed.message)
  try {
    const result = await createDecision(scope, parsed.value, actor)
    if (!result.ok) return jsonError(STATUS[result.reason] ?? 409, result.reason, result.message)
    return NextResponse.json(result.decision, { status: 201 })
  } catch (error) {
    console.error("Codex decision create failed:", error)
    return jsonError(500, "decision_failed", "The decision was not saved. Try again.")
  }
}
