import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { ONBOARDING_MARKER, saveTemplateItem, templateItems } from "@/lib/clientOnboarding/store.server"
import { isTemplate } from "@/lib/clientOnboarding/template"
import { isMarkerApplied } from "@/lib/db/markers"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Admin > Onboarding checklist (Q570, Q571). Admin only.
 *   GET ?template=full|light   every item, turned-off ones too
 *   POST { template, key, phase, label, ownerRole, how, dueDay, required, sort, active, isNew }  add (409 on a clash) or change one item
 * Items are turned off, never deleted. Auto ticks belong to the code and can't be set here.
 */
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)
const int = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const template = request.nextUrl.searchParams.get("template") ?? "full"
  if (!isTemplate(template)) return NextResponse.json({ error: "template must be full or light." }, { status: 400 })
  try {
    if (!(await isMarkerApplied(ONBOARDING_MARKER))) return NextResponse.json({ ready: false, items: [] })
    return NextResponse.json({ ready: true, items: await templateItems(template, true) })
  } catch (err) {
    console.error("[api/admin/onboarding-templates GET]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const key = text(b?.key, 20)
  const label = text(b?.label, 500)
  const ownerRole = text(b?.ownerRole, 200)
  const how = text(b?.how, 200) ?? "Tick"
  const phase = int(b?.phase, 1, 5)
  const dueDay = int(b?.dueDay, 0, 365)
  const sort = int(b?.sort, 0, 100000)
  if (!b || !isTemplate(b.template) || !key || !label || !ownerRole || phase === null || dueDay === null || sort === null) {
    return NextResponse.json({ error: "template, key, phase (1 to 5), label, owner, due day (0 to 365) and order are required." }, { status: 400 })
  }
  if (b.required !== "R" && b.required !== "D30") return NextResponse.json({ error: "required must be R or D30." }, { status: 400 })
  try {
    const out = await saveTemplateItem(
      { template: b.template, key, phase, label, ownerRole, how, dueDay, required: b.required, sort, active: b.active !== false },
      actor,
      b.isNew === true,
    )
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/admin/onboarding-templates POST]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
