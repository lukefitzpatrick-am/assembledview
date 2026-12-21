import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { readFormAnswers, saveFormAnswers } from "@/lib/clientOnboarding/forms.server"
import { isItemState } from "@/lib/clientOnboarding/rules"
import { readOnboarding, saveItem, setSetupStatus, startSetup } from "@/lib/clientOnboarding/store.server"
import { isTemplate } from "@/lib/clientOnboarding/template"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { listStaff } from "@/lib/newBusiness/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * A client's Onboarding tab (CC1, Q570 to Q579). Admin only, like the client hub.
 *   GET   the set-up, the checklist with auto ticks, and the staff for the owner picker
 *   POST  { action: "start", template, leadEmail }               start onboarding for this client
 *         { action: "item", key, state, note?, ownerEmail? }      a person changes one item
 *         { action: "status", to: "active" | "archived" | "setting_up" }  close, archive or reopen
 *         { action: "form_answers", answers }                     save ticked client information form answers (SQL 0190)
 */
type Ctx = { params: Promise<{ id: string }> }

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function clientIdOf(params: Ctx["params"]): Promise<number | null> {
  const id = Number((await params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  try {
    const [read, staff, formAnswers] = await Promise.all([readOnboarding(clientId), listStaff(), readFormAnswers(clientId)])
    if (!read) return NextResponse.json({ ready: false, setup: null, view: null, staff, formAnswers })
    return NextResponse.json({ ready: true, ...read, staff, formAnswers })
  } catch (err) {
    console.error("[api/clients/onboarding GET]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

async function handlePOST(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return bad("Your login has no email.")
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  try {
    let out
    if (body?.action === "start") {
      if (!isTemplate(body.template)) return bad("Pick a checklist.")
      out = await startSetup({ clientId, template: body.template, leadEmail: text(body.leadEmail, 320)?.toLowerCase() ?? null, actor })
    } else if (body?.action === "item") {
      const key = text(body.key, 20)
      if (!key || !isItemState(body.state)) return bad("key and state are required.")
      out = await saveItem({
        clientId,
        key,
        state: body.state,
        note: text(body.note, 2000),
        ownerEmail: text(body.ownerEmail, 320)?.toLowerCase() ?? null,
        actor,
      })
    } else if (body?.action === "status") {
      const to = body.to
      if (to !== "active" && to !== "archived" && to !== "setting_up") return bad("to must be active, archived or setting_up.")
      out = await setSetupStatus({ clientId, to, actor })
    } else if (body?.action === "form_answers") {
      const answers = body.answers
      if (!answers || typeof answers !== "object" || Array.isArray(answers)) return bad("answers are required.")
      out = await saveFormAnswers({ clientId, answers: answers as Record<string, unknown>, actor })
      if (!out.ok) return NextResponse.json({ error: out.error, fieldErrors: out.fieldErrors }, { status: out.status })
    } else {
      return bad("Unknown action.")
    }
    if (!out.ok) return bad(out.error, out.status)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/clients/onboarding POST]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

export const POST = withAdminAudit(handlePOST)
