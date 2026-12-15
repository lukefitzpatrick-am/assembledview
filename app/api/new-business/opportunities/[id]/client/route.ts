import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { setupFromOpportunity } from "@/lib/clientOnboarding/store.server"
import { isTemplate } from "@/lib/clientOnboarding/template"
import { INVALID_MBA_IDENTIFIER } from "@/lib/data/writeClients"
import { isUniqueViolation, safeErrorMessage } from "@/lib/db/pgError"
import { requireAdmin } from "@/lib/requireRole"

import { newBusinessGate, readId } from "../../../_gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * CC2 won handover: POST { name, code, template, leadEmail } on a won opportunity
 * for a prospect saves the client (status Setting up) linked both ways to the
 * opportunity, and returns its slug for the Onboarding tab. Admins, switch new_business.
 */
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const gate = await newBusinessGate(await requireAdmin(request))
  if ("response" in gate) return gate.response
  const id = await readId(context)
  if (!id) return NextResponse.json({ error: "Opportunity not found." }, { status: 404 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const name = text(body?.name, 200)
  const code = text(body?.code, 20)?.toLowerCase() ?? null
  if (!name || !code) return NextResponse.json({ error: "Client name and code are required." }, { status: 400 })
  if (!isTemplate(body?.template)) return NextResponse.json({ error: "Pick a checklist." }, { status: 400 })
  try {
    const out = await setupFromOpportunity({
      opportunityId: id,
      name,
      code,
      template: body.template,
      leadEmail: text(body?.leadEmail, 320)?.toLowerCase() ?? null,
      actor: gate.actor,
    })
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.startsWith(INVALID_MBA_IDENTIFIER)) return NextResponse.json({ error: message }, { status: 400 })
    if (isUniqueViolation(err)) return NextResponse.json({ error: "A client with this name or code already exists." }, { status: 409 })
    console.error("[api/new-business/opportunities/client POST]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
