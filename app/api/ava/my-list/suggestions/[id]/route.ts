/**
 * POST /api/ava/my-list/suggestions/[id] (Q88, switch ava_inbox_scan):
 * { action: "accept" | "dismiss", clientId? }. Accept makes a Tasks item for
 * the person through AVA's one Codex task writer (same checks as Create on a
 * card, and one ava_action_log row); a suggestion with no client needs the
 * client the person picks.
 * The owner's own suggestions only, each decided once.
 */
import { NextRequest, NextResponse } from "next/server"

import { claimProposal, finishAction } from "@/lib/ava/actions/actionLog"
import { createTaskFromAvaProposal } from "@/lib/ava/actions/codexTask"
import { decideSuggestion, finishAccept, getSuggestion } from "@/lib/ava/inbox/repo"
import { myListOwner } from "@/lib/ava/inbox/routeGate"
import { requireRole } from "@/lib/requireRole"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isMarkerApplied } from "@/lib/db/markers"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return staff.response
  const gate = await myListOwner(staff)
  if ("response" in gate) return gate.response
  const id = Number((await params).id)
  const body = (await request.json().catch(() => null)) as { action?: unknown; clientId?: unknown } | null
  if (!Number.isInteger(id) || id <= 0 || (body?.action !== "accept" && body?.action !== "dismiss")) {
    return NextResponse.json({ error: "Send accept or dismiss." }, { status: 400 })
  }
  const s = await getSuggestion(gate.me, id)
  if (!s || s.status !== "proposed") return NextResponse.json({ error: "That suggestion was already handled." }, { status: 409 })
  if (body.action === "dismiss") {
    return (await decideSuggestion(gate.me, id, { status: "dismissed" }))
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "That suggestion was already handled." }, { status: 409 })
  }
  const clientId = s.clientId ?? (Number.isInteger(body.clientId) && Number(body.clientId) > 0 ? Number(body.clientId) : null)
  if (clientId == null) return NextResponse.json({ error: "Pick the client for this task." }, { status: 400 })
  if (!(await isMarkerApplied("0131_ava_action_log"))) return NextResponse.json({ error: "Making tasks from My list needs migration 0131 first." }, { status: 503 })
  const due = s.dueDate && s.dueDate >= getMelbourneTodayISO() ? s.dueDate : null
  const proposal = { title: s.title, clientId, clientName: "", mbaNumber: null, dueOn: due, assigneeEmail: gate.me }
  // Claim first (the suggestion, then its one log row), so a second press can't make a second task.
  if (!(await decideSuggestion(gate.me, id, { status: "accepted" }))) {
    return NextResponse.json({ error: "That suggestion was already handled." }, { status: 409 })
  }
  let taskId: number | null = null
  try {
    const logId = await claimProposal({
      action: "codex_task_create",
      hash: `inbox:${gate.me}:${id}`,
      ask: null,
      proposal: { ...proposal, inboxSuggestionId: id, source: s.sourceKind },
      proposedByEmail: gate.me,
      confirmedByEmail: gate.me,
    })
    if (logId == null) return NextResponse.json({ error: "That suggestion was already handled." }, { status: 409 })
    const made = await createTaskFromAvaProposal(proposal, gate.me)
    if (made.ok) taskId = made.id
    await finishAction(logId, made.ok ? { status: "applied", resultRef: `task:${made.id}` } : { status: "refused", error: made.error })
    if (!made.ok) {
      await finishAccept(gate.me, id, null)
      return NextResponse.json({ error: made.error }, { status: 400 })
    }
    await finishAccept(gate.me, id, made.id)
    return NextResponse.json({ ok: true, taskId: made.id })
  } catch (error) {
    // Put it back only when no task was made; a made task keeps the row accepted.
    if (taskId == null) await finishAccept(gate.me, id, null).catch(() => undefined)
    console.error("[AVA] my list accept failed", error instanceof Error ? error.name : "error")
    return taskId == null
      ? NextResponse.json({ error: "The task could not be made." }, { status: 500 })
      : NextResponse.json({ ok: true, taskId })
  }
}

export const POST = withAdminAudit(handlePOST)
