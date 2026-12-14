import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { campaignTeamsAudit, fixCampaignTeams } from "@/lib/m365/links/campaignAudit.server"
import { addMissingCampaignFolders, campaignFolderCheck } from "@/lib/m365/links/campaignFolders.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Campaign path phase B (admins, switch m365_campaign_create):
 *   GET ?mba=              "11 of 13 folders": the template folders the campaign folder has, and the missing ones
 *   POST { mba, names }    makes the missing folders the person saw listed; nothing is renamed, moved or deleted
 * Teams audit (switch m365_campaign_audit too, Q420):
 *   GET ?mba=&audit=1      the channel name and every template folder: OK, Rename (near miss) or Add
 *   POST { mba, fix: { channelTo, renames: [{ fromId, name }], adds } }  applies only the ticked changes a fresh audit still lists the same way
 */
const names = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is string => typeof n === "string" && n.length <= 100).slice(0, 40) : [])
const readMba = (v: unknown) => (typeof v === "string" && v.trim() && v.trim().length <= 40 ? v.trim() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_campaign_create"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const mba = readMba(request.nextUrl.searchParams.get("mba"))
  if (!mba) return NextResponse.json({ error: "mba is required." }, { status: 400 })
  if (request.nextUrl.searchParams.get("audit") === "1") {
    if (!(await isFeatureOn("m365_campaign_audit"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const audit = await campaignTeamsAudit(mba)
    if (!audit.ok) return NextResponse.json({ error: audit.error }, { status: audit.status })
    return NextResponse.json(audit)
  }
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
  const body = (await request.json().catch(() => null)) as { mba?: unknown; names?: unknown; fix?: { channelTo?: unknown; renames?: unknown; adds?: unknown } } | null
  const mba = readMba(body?.mba)
  if (mba && body?.fix && typeof body.fix === "object") {
    if (!(await isFeatureOn("m365_campaign_audit"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const renames = (Array.isArray(body.fix.renames) ? body.fix.renames : [])
      .filter((r): r is { fromId: string; name: string } => typeof r?.fromId === "string" && typeof r?.name === "string" && r.fromId.length <= 200 && r.name.length <= 100)
      .slice(0, 40)
      .map((r) => ({ fromId: r.fromId, name: r.name }))
    const channelTo = typeof body.fix.channelTo === "string" && body.fix.channelTo.length <= 100 ? body.fix.channelTo : null
    const fix = { channelTo, renames, adds: names(body.fix.adds) }
    if (!fix.channelTo && fix.renames.length === 0 && fix.adds.length === 0) return NextResponse.json({ error: "Tick at least one change." }, { status: 400 })
    const fixed = await fixCampaignTeams(mba, fix, actor)
    if (!fixed.ok) return NextResponse.json({ error: fixed.error }, { status: fixed.status })
    return NextResponse.json(fixed)
  }
  const picked = names(body?.names)
  if (!mba || picked.length === 0) return NextResponse.json({ error: "mba and names are required." }, { status: 400 })
  const out = await addMissingCampaignFolders(mba, picked, actor)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  return NextResponse.json(out)
}

export const POST = withAdminAudit(handlePOST)
