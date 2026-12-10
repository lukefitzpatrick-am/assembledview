import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { createCampaignInTeams } from "@/lib/m365/links/create.server"
import { isStaffEmail } from "@/lib/m365/links/write"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Phase 1 (admins, switch m365_campaign_create): make the campaign's Teams
 * channel and folders and add its team. POST { mba, people: string[] }.
 * Running it again on a failed set-up finishes it (Retry). Never renames,
 * moves or deletes anything in Microsoft 365.
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_campaign_create"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { mba?: unknown; people?: unknown } | null
  const mba = typeof body?.mba === "string" ? body.mba.trim() : ""
  if (!mba || mba.length > 40) return NextResponse.json({ error: "mba is required." }, { status: 400 })
  const raw = Array.isArray(body?.people) ? body.people : []
  const people = [...new Set(raw.map((p) => (typeof p === "string" ? p.trim().toLowerCase() : "")).filter(Boolean))]
  if (people.length > 20) return NextResponse.json({ error: "Pick at most 20 people." }, { status: 400 })
  const outside = people.filter((p) => !isStaffEmail(p))
  if (outside.length) return NextResponse.json({ error: `Only Assembled Media staff can be added: ${outside.join(", ")}` }, { status: 400 })

  const out = await createCampaignInTeams(mba, people, actor)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  const r = out.result
  return NextResponse.json({
    ok: true,
    name: r.state.name,
    webUrl: r.state.webUrl,
    channelWebUrl: r.state.channelWebUrl,
    madeFolders: r.madeFolders,
    reusedFolders: r.reusedFolders,
    peopleAdded: r.peopleAdded,
    peopleFailed: r.peopleFailed,
  })
}

export const POST = withAdminAudit(handlePOST)
