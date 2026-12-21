import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import {
  dueToMove,
  dueToRename,
  moveBack,
  moveCampaignNow,
  recentMoves,
  rolloutClients,
  runPreviousCampaigns,
  setRollout,
} from "@/lib/m365/links/previousCampaigns.server"
import { listActiveLinks } from "@/lib/m365/links/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * zz Previous Campaigns (admins, switch m365_previous_campaigns, SQL 0167):
 *   GET                              clients the daily rule acts on, what it would rename "zz - " and move next
 *                                    (AV's records only: the catch-up preview, Q914),
 *                                    campaigns a person moved back, and the newest moves
 *   POST { action: "run" }           runs the daily rule now (the same as the morning run: up to 20 renames and 20 moves)
 *   POST { action: "move", mba }     moves one campaign now
 *   POST { action: "back", mba }     Move back: folder back to the top of the library, channel unarchived
 *   POST { action: "client_on" | "client_off", code }   turns the daily rule on or off for one client
 */
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null)
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })
const notReady = () => NextResponse.json({ error: "Run SQL 0167 first.", ready: false }, { status: 503 })

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_previous_campaigns"))) return notFound()
  try {
    const clients = await rolloutClients()
    if (clients === null) return notReady()
    const codes = clients.map((c) => c.code)
    const [{ due, held }, renames, moves, links] = await Promise.all([dueToMove(codes), dueToRename(codes), recentMoves(), listActiveLinks()])
    const linkedClients = (links ?? []).filter((l) => l.recordType === "client" && l.clientCode).map((l) => ({ code: l.clientCode!, name: l.name }))
    return NextResponse.json({ ready: true, clients, linkedClients, due, held, renames, moves: moves ?? [] })
  } catch (err) {
    console.error("[api/admin/m365-links/previous-campaigns GET]", err)
    return NextResponse.json({ error: "Could not read the moves." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("m365_previous_campaigns"))) return notFound()
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const action = body?.action
  try {
    if (action === "run") {
      const out = await runPreviousCampaigns(actor)
      return "ok" in out ? NextResponse.json({ error: out.error }, { status: out.status }) : NextResponse.json({ ok: true, ...out })
    }
    if (action === "move" || action === "back") {
      const mba = text(body?.mba, 40)
      if (!mba) return NextResponse.json({ error: "mba is required." }, { status: 400 })
      const out = action === "move" ? await moveCampaignNow(mba, actor) : await moveBack(mba, actor)
      return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status })
    }
    if (action === "client_on" || action === "client_off") {
      const code = text(body?.code, 20)
      if (!code) return NextResponse.json({ error: "code is required." }, { status: 400 })
      const out = await setRollout(code, action === "client_on", actor)
      return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status })
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  } catch (err) {
    console.error("[api/admin/m365-links/previous-campaigns POST]", err)
    return NextResponse.json({ error: "Could not finish. Nothing more was changed." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
