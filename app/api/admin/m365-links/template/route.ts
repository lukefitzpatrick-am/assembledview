import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { cleanFolderList } from "@/lib/m365/links/folderTemplate"
import { latestTemplate, saveTemplate, type TemplateKind } from "@/lib/m365/links/templates.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Folder templates (admins). GET ?kind= the one in use; POST { kind, folders } saves a new version (history kept).
 * kind: campaign (default; SQL 0148) or client_general (the General channel's folders; SQL 0167).
 */
const kindOf = (v: unknown): TemplateKind | null => (v === undefined || v === null || v === "campaign" ? "campaign" : v === "client_general" ? "client_general" : null)
const sqlFor = (kind: TemplateKind) => (kind === "campaign" ? "0148" : "0167")

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const kind = kindOf(request.nextUrl.searchParams.get("kind"))
  if (!kind) return NextResponse.json({ error: "Unknown kind." }, { status: 400 })
  const t = await latestTemplate(kind)
  return t ? NextResponse.json({ ready: true, ...t }) : NextResponse.json({ ready: false, error: `Run SQL ${sqlFor(kind)} first.` }, { status: 503 })
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { kind?: unknown; folders?: unknown } | null
  const kind = kindOf(body?.kind)
  if (!kind) return NextResponse.json({ error: "Unknown kind." }, { status: 400 })
  const parsed = cleanFolderList(body?.folders)
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!(await saveTemplate(kind, parsed.folders, actor))) return NextResponse.json({ error: `Run SQL ${sqlFor(kind)} first.` }, { status: 503 })
  return NextResponse.json({ ok: true })
}

export const POST = withAdminAudit(handlePOST)
