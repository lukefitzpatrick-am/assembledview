import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { clientsForTeam, linkClientTeam, teamsForClient } from "@/lib/m365/links/clientLink.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Link a client to its Team with the shared picker (admins, switch m365_link_picker):
 *   GET ?code=<client code>   every Team, best match first, linked ones say to what
 *   GET ?teamName=<name>      every AV client, best match for that Team first
 *   POST { code, teamId[, siteAddress] }  links them; nothing changes in Microsoft 365
 */
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_link_picker"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const code = text(request.nextUrl.searchParams.get("code"), 40)
  const teamName = text(request.nextUrl.searchParams.get("teamName"), 400)
  if (!code && !teamName) return NextResponse.json({ error: "code or teamName is required." }, { status: 400 })
  const out = code ? await teamsForClient(code) : await clientsForTeam(teamName!)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  return NextResponse.json(out)
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_link_picker"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { code?: unknown; teamId?: unknown; siteAddress?: unknown } | null
  const code = text(body?.code, 40)
  const teamId = text(body?.teamId, 200)
  if (!code || !teamId) return NextResponse.json({ error: "code and teamId are required." }, { status: 400 })
  const out = await linkClientTeam(code, teamId, actor, text(body?.siteAddress, 2000) ?? undefined)
  if (!out.ok) return NextResponse.json({ error: out.error, needsSite: "needsSite" in out ? out.needsSite : undefined }, { status: out.status })
  return NextResponse.json(out)
}

export const POST = withAdminAudit(handlePOST)
