import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { addClientGeneralFolders, clientGeneralCheck } from "@/lib/m365/links/clientGeneral.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * A client's General folders against the General template (admins, switch m365_client_general_check, Q499):
 *   GET ?code=               how many template folders the General folder has, and the missing ones
 *   POST { code, names }     makes the ticked missing folders; nothing is renamed, moved or removed
 */
const code = (v: unknown) => (typeof v === "string" && /^[a-z0-9]{2,20}$/i.test(v.trim()) ? v.trim().toLowerCase() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_client_general_check"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const c = code(request.nextUrl.searchParams.get("code"))
  if (!c) return NextResponse.json({ error: "code is required." }, { status: 400 })
  const out = await clientGeneralCheck(c)
  return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status })
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_client_general_check"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as { code?: unknown; names?: unknown } | null
  const c = code(body?.code)
  if (!c) return NextResponse.json({ error: "code is required." }, { status: 400 })
  const names = Array.isArray(body?.names) ? body.names.filter((n): n is string => typeof n === "string" && n.length <= 100).slice(0, 40) : []
  const out = await addClientGeneralFolders(c, names, actor)
  return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status })
}

export const POST = withAdminAudit(handlePOST)
