import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { readScopeTemplateHistory, saveScopeTemplate } from "@/lib/data/scopeTemplatesStore"
import { isScopeType, parseScopeTemplate } from "@/lib/scopes/scopeTemplates"

type Ctx = { params: Promise<{ type: string }> }

/** GET: earlier saves of one type (who and when), newest first. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  const { type } = await params
  if (!isScopeType(type)) return NextResponse.json({ error: "Unknown scope type" }, { status: 404 })
  try {
    return NextResponse.json({ history: await readScopeTemplateHistory(type) })
  } catch (error) {
    console.error("Failed to read scope template history:", error)
    return NextResponse.json({ error: "Failed to read template history" }, { status: 500 })
  }
}

/** POST: save a new version of the type's template. Any admin (Q218). */
async function handlePOST(req: NextRequest, { params }: Ctx) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  const { type } = await params
  if (!isScopeType(type)) return NextResponse.json({ error: "Unknown scope type" }, { status: 404 })
  try {
    const body = await req.json().catch(() => null)
    const template = parseScopeTemplate(body?.template)
    if (!template) return NextResponse.json({ error: "Pick how this type bills" }, { status: 400 })
    const actor = typeof gate.session?.user?.email === "string" ? gate.session.user.email.trim().toLowerCase() : null
    await saveScopeTemplate(type, template, body?.approved === true, actor)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Failed to save scope template:", error)
    return NextResponse.json({ error: "Failed to save template" }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
