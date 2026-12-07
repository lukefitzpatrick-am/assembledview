/**
 * POST /api/ava/my-list/suggestions/[id] (Q88, switch ava_inbox_scan):
 * { action: "accept" | "dismiss", clientId? }. Accept makes a Tasks item for
 * the person through AVA's one Codex task writer (same checks as Create on a
 * card); a suggestion with no client needs the client the person picks.
 * The owner's own suggestions only, each decided once.
 */
import { NextRequest, NextResponse } from "next/server"

import { createTaskFromAvaProposal } from "@/lib/ava/actions/codexTask"
import { decideSuggestion, finishAccept, getSuggestion } from "@/lib/ava/inbox/repo"
import { myListGate } from "@/lib/ava/inbox/routeGate"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await myListGate(request)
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
  // Claim first, so a second press can't make a second task.
  if (!(await decideSuggestion(gate.me, id, { status: "accepted" }))) {
    return NextResponse.json({ error: "That suggestion was already handled." }, { status: 409 })
  }
  try {
    const due = s.dueDate && s.dueDate >= getMelbourneTodayISO() ? s.dueDate : null
    const made = await createTaskFromAvaProposal({ title: s.title, clientId, clientName: "", mbaNumber: null, dueOn: due, assigneeEmail: gate.me }, gate.me)
    await finishAccept(gate.me, id, made.ok ? made.id : null)
    return made.ok ? NextResponse.json({ ok: true, taskId: made.id }) : NextResponse.json({ error: made.error }, { status: 400 })
  } catch (error) {
    await finishAccept(gate.me, id, null)
    console.error("[AVA] my list accept failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "The task could not be made." }, { status: 500 })
  }
}
