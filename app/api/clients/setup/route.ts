import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { createClientAndStart } from "@/lib/clientOnboarding/store.server"
import { isTemplate } from "@/lib/clientOnboarding/template"
import { INVALID_MBA_IDENTIFIER } from "@/lib/data/writeClients"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { listStaff } from "@/lib/newBusiness/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Start set-up (CC1, Q530): POST { name, code, template, leadEmail } saves a new
 * client with only its name and code, status "Setting up", and returns its id
 * and slug so the page can open its Onboarding tab. GET gives the staff for the
 * account lead picker. Admin only.
 */
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  return NextResponse.json({ staff: await listStaff() })
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const name = text(body?.name, 200)
  const code = text(body?.code, 20)?.toLowerCase() ?? null
  if (!name || !code) return NextResponse.json({ error: "Client name and code are required." }, { status: 400 })
  if (!isTemplate(body?.template)) return NextResponse.json({ error: "Pick a checklist." }, { status: 400 })
  try {
    const out = await createClientAndStart({
      name,
      code,
      template: body.template,
      leadEmail: text(body?.leadEmail, 320)?.toLowerCase() ?? null,
      actor,
    })
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.startsWith(INVALID_MBA_IDENTIFIER)) return NextResponse.json({ error: message }, { status: 400 })
    console.error("[api/clients/setup POST]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
