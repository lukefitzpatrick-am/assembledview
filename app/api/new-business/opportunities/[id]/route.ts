import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { requireAdmin } from "@/lib/requireRole"
import { getDb } from "@/db"
import { parseOpportunityInput } from "@/lib/newBusiness/opportunity"
import { updateOpportunity } from "@/lib/newBusiness/store.server"

import { newBusinessGate, ownerRefusal, readId } from "../../_gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** NB1: edit an opportunity or move its stage (each move is kept in opportunity_stage_events; Lost needs a reason). */
async function handlePATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const gate = await newBusinessGate(await requireAdmin(request))
  if ("response" in gate) return gate.response
  const id = await readId(context)
  if (!id) return NextResponse.json({ error: "Opportunity not found." }, { status: 404 })
  const parsed = parseOpportunityInput(await request.json().catch(() => null), "update")
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const refused = ownerRefusal(parsed.value.ownerEmail)
  if (refused) return refused
  const saved = await updateOpportunity(getDb(), id, parsed.value, gate.actor)
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status })
  return NextResponse.json({ ok: true })
}

export const PATCH = withAdminAudit(handlePATCH)
