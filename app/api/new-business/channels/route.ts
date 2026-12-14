import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { requireAdmin } from "@/lib/requireRole"
import { createFromChannel } from "@/lib/newBusiness/teams.server"

import { newBusinessGate } from "../_gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/** NB1: "Create opportunity from this channel". POST { channelId }. Makes a Lead linked to an existing New Business channel; reads Microsoft 365 only. */
async function handlePOST(request: NextRequest) {
  const gate = await newBusinessGate(await requireAdmin(request))
  if ("response" in gate) return gate.response
  const body = (await request.json().catch(() => null)) as { channelId?: unknown } | null
  const channelId = typeof body?.channelId === "string" && body.channelId.length <= 200 ? body.channelId : ""
  if (!channelId) return NextResponse.json({ error: "Pick a channel." }, { status: 400 })
  const out = await createFromChannel(channelId, gate.actor)
  return out.ok ? NextResponse.json({ ok: true, id: out.id }, { status: 201 }) : NextResponse.json({ error: out.error }, { status: out.status })
}

export const POST = withAdminAudit(handlePOST)
