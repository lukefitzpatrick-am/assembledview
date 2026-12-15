import { NextRequest, NextResponse } from "next/server"

import { campaignLiveState, clientView } from "@/lib/m365/links/clientView.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Admin > Microsoft 365, one client (admins, reads only; Q590-Q594):
 *   GET ?code=   the client's Teams link, whether the zz Previous Campaigns rule is on for it, and every AV campaign
 *                of the client (MBA starts with the code) with its link and what the rule does with it
 *   GET ?mba=    what Microsoft says now about the campaign's folder and channel, its move rows and its last log lines
 */
const code = (v: string | null) => (v && /^[a-z0-9]{2,20}$/i.test(v.trim()) ? v.trim().toLowerCase() : null)
const mba = (v: string | null) => (v && /^[a-z0-9]{2,40}$/i.test(v.trim()) ? v.trim() : null)

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const params = request.nextUrl.searchParams
  const started = Date.now()
  // Same "slow:" line as the Campaigns list, so a slow read shows in the npm start window.
  const timed = (what: string, value: unknown) => {
    const ms = Date.now() - started
    if (ms > 1000) console.warn(`[api/admin/m365-links/client-view] slow: ${what} ${ms} ms`)
    return NextResponse.json(value)
  }
  try {
    const m = mba(params.get("mba"))
    if (m) return timed(`mba=${m}`, await campaignLiveState(m))
    const c = code(params.get("code"))
    if (!c) return NextResponse.json({ error: "code or mba is required." }, { status: 400 })
    return timed(`code=${c}`, await clientView(c))
  } catch (err) {
    console.error("[api/admin/m365-links/client-view GET]", err)
    return NextResponse.json({ error: "Could not read this client." }, { status: 500 })
  }
}
