import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { cleanFolderList } from "@/lib/m365/links/folderTemplate"
import { latestCampaignTemplate, saveCampaignTemplate } from "@/lib/m365/links/templates.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** The campaign folder template (admins). GET the one in use; POST { folders } saves a new version (history kept). */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const t = await latestCampaignTemplate()
  return t ? NextResponse.json({ ready: true, ...t }) : NextResponse.json({ ready: false, error: "Run SQL 0148 first." }, { status: 503 })
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { folders?: unknown } | null
  const parsed = cleanFolderList(body?.folders)
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!(await saveCampaignTemplate(parsed.folders, actor))) return NextResponse.json({ error: "Run SQL 0148 first." }, { status: 503 })
  return NextResponse.json({ ok: true })
}

export const POST = withAdminAudit(handlePOST)
