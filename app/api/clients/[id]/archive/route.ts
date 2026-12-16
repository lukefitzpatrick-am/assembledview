import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { archiveRefusal } from "@/lib/clients/archive"
import { loadArchiveCheck, readClientArchive, setClientArchived } from "@/lib/clients/archive.server"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Archive or restore a client (Q705-714). Admin only, like the client hub.
 *   GET                     archive state plus what would stop it (open campaigns, unpaid invoices)
 *   POST { action: "archive", reason }   refused while a campaign is live or to come, or an invoice is unpaid (Q705)
 *   POST { action: "restore" }
 */
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function clientIdOf(params: Ctx["params"]): Promise<number | null> {
  const id = Number((await params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  const state = await readClientArchive(clientId)
  if (!state) return bad("Client not found.", 404)
  const check = state.archivedAt ? null : await loadArchiveCheck(clientId, getMelbourneTodayISO())
  return NextResponse.json({ ...state, check })
}

async function handlePOST(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const action = body?.action
  if (action !== "archive" && action !== "restore") return bad("action must be archive or restore.")

  const state = await readClientArchive(clientId)
  if (!state) return bad("Client not found.", 404)

  if (action === "restore") {
    if (state.archivedAt) await setClientArchived(clientId, { archived: false })
    return NextResponse.json({ ok: true })
  }

  if (state.archivedAt) return NextResponse.json({ ok: true })
  const actor = String(gate.session?.user?.email ?? "").trim().toLowerCase()
  if (!actor) return bad("Your login has no email.")
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : ""
  if (!reason) return bad("Give a reason.")
  const refusal = archiveRefusal(await loadArchiveCheck(clientId, getMelbourneTodayISO()))
  if (refusal) return bad(refusal, 409)
  await setClientArchived(clientId, { archived: true, actor, reason })
  return NextResponse.json({ ok: true })
}

export const POST = withAdminAudit(handlePOST)
