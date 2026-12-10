import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { addMissingCampaignFolders, campaignFolderCheck } from "@/lib/m365/links/campaignFolders.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Campaign path phase B (admins, switch m365_campaign_create):
 *   GET ?mba=              "11 of 13 folders": the template folders the campaign folder has, and the missing ones
 *   POST { mba, names }    makes the missing folders the person saw listed; nothing is renamed, moved or deleted
 */
const readMba = (v: unknown) => (typeof v === "string" && v.trim() && v.trim().length <= 40 ? v.trim() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_campaign_create"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const mba = readMba(request.nextUrl.searchParams.get("mba"))
  if (!mba) return NextResponse.json({ error: "mba is required." }, { status: 400 })
  const out = await campaignFolderCheck(mba)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  return NextResponse.json(out)
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_campaign_create"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { mba?: unknown; names?: unknown } | null
  const mba = readMba(body?.mba)
  const names = Array.isArray(body?.names) ? body.names.filter((n): n is string => typeof n === "string" && n.length <= 100).slice(0, 40) : []
  if (!mba || names.length === 0) return NextResponse.json({ error: "mba and names are required." }, { status: 400 })
  const out = await addMissingCampaignFolders(mba, names, actor)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  return NextResponse.json(out)
}

export const POST = withAdminAudit(handlePOST)
