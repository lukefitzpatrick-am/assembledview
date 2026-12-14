import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { requireAdmin } from "@/lib/requireRole"
import { getDb } from "@/db"
import { startPitchProject } from "@/lib/newBusiness/codex.server"
import { parseOpportunityInput } from "@/lib/newBusiness/opportunity"
import { createOpportunity } from "@/lib/newBusiness/store.server"
import { linkSameNamedChannel, setUpProspectInTeams } from "@/lib/newBusiness/teams.server"

import { channelPeople, newBusinessGate, ownerRefusal } from "../_gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * NB1: make an opportunity, then its New Business channel and folders (Q366)
 * and, with Codex projects on, its pitch project (Q365). The opportunity is
 * saved first; a Teams or Codex failure is reported and can be retried from
 * the opportunity page.
 */
async function handlePOST(request: NextRequest) {
  const gate = await newBusinessGate(await requireAdmin(request))
  if ("response" in gate) return gate.response
  const body: unknown = await request.json().catch(() => null)
  const parsed = parseOpportunityInput(body, "create")
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const refused = ownerRefusal(parsed.value.ownerEmail)
  if (refused) return refused
  const input = { ...parsed.value, ownerEmail: parsed.value.ownerEmail ?? gate.actor }

  const saved = await createOpportunity(getDb(), input, gate.actor)
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status })

  // Q385: the form found a channel with this name already in the New Business Team, so link it instead.
  const linkExisting = (body as { linkExisting?: unknown } | null)?.linkExisting === true
  const teams = linkExisting ? await linkSameNamedChannel(saved.id) : await setUpProspectInTeams(saved.id, channelPeople(input.ownerEmail, gate.actor))
  const codexError = await startPitchProject({ id: saved.id, name: input.name!, clientId: input.clientId ?? null, ownerEmail: input.ownerEmail, nda: input.nda ?? false }, gate.actor)
  return NextResponse.json({ ok: true, id: saved.id, teams: teams.ok ? teams : { error: teams.error }, codexError }, { status: 201 })
}

export const POST = withAdminAudit(handlePOST)
