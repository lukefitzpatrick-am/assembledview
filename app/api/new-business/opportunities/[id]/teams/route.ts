import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { requireAdmin } from "@/lib/requireRole"
import { getDb } from "@/db"
import { startPitchProject } from "@/lib/newBusiness/codex.server"
import { getOpportunity } from "@/lib/newBusiness/store.server"
import { linkChannel, setUpProspectInTeams } from "@/lib/newBusiness/teams.server"

import { channelPeople, newBusinessGate, readId } from "../../../_gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * NB1 retry. POST {} makes (or finishes) the opportunity's channel and
 * folders; POST { what: "link", channelId? } links a New Business channel that is already
 * there: the one picked, or the one with its name (read only in Microsoft 365); POST { what: "codex" } makes its Codex pitch project.
 */
async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const gate = await newBusinessGate(await requireAdmin(request))
  if ("response" in gate) return gate.response
  const id = await readId(context)
  const found = id ? await getOpportunity(getDb(), id) : null
  if (!id || !found) return NextResponse.json({ error: "Opportunity not found." }, { status: 404 })
  const o = found.row
  const body = (await request.json().catch(() => null)) as { what?: unknown; channelId?: unknown } | null
  if (body?.what === "codex") {
    if (o.codexProjectId) return NextResponse.json({ error: "This opportunity already has a Codex project." }, { status: 409 })
    const error = await startPitchProject({ id, name: o.name, clientId: o.clientId, ownerEmail: o.ownerEmail, nda: o.nda }, gate.actor)
    return error ? NextResponse.json({ error }, { status: 502 }) : NextResponse.json({ ok: true })
  }
  if (body?.what === "link") {
    const channelId = typeof body.channelId === "string" && body.channelId.trim() ? body.channelId.trim().slice(0, 200) : undefined
    const linked = await linkChannel(id, channelId)
    return linked.ok ? NextResponse.json(linked) : NextResponse.json({ error: linked.error }, { status: linked.status })
  }
  const out = await setUpProspectInTeams(id, channelPeople(o.ownerEmail, gate.actor))
  return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status })
}

export const POST = withAdminAudit(handlePOST)
