import { NextRequest, NextResponse } from "next/server"

import { followerEmail, NO_EMAIL_RESPONSE } from "@/lib/campaignFollows/http"
import { setClientStar } from "@/lib/clientFollows/store.server"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"
export const revalidate = 0

type Ctx = { params: Promise<{ id: string }> }

/**
 * Star a client you work on (Luke 16 Dec 2026), from the Clients list. Staff
 * only: a client never stars and never sees stars (no client route reads
 * client_follows).
 *   PUT    star (idempotent)
 *   DELETE unstar (idempotent; deletes the row)
 * Both answer { client_id, starred }.
 */
async function handle(request: NextRequest, ctx: Ctx, on: boolean) {
  const raw = (await ctx.params).id
  const clientId = Number(raw)
  if (!/^\d+$/.test(raw ?? "") || !Number.isSafeInteger(clientId) || clientId <= 0) {
    return NextResponse.json({ error: "Invalid client id" }, { status: 400 })
  }
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response
  const email = await followerEmail(gate)
  if (!email) return NO_EMAIL_RESPONSE()
  try {
    const result = await setClientStar(clientId, email, on)
    if (result.status === "missing_table") {
      return NextResponse.json(
        { error: "Starring clients needs a database update (0176).", code: "CLIENT_FOLLOWS_NOT_READY" },
        { status: 503 },
      )
    }
    if (result.status === "not_found") return NextResponse.json({ error: "Client not found" }, { status: 404 })
    return NextResponse.json({ client_id: clientId, starred: on })
  } catch (err) {
    console.error("[api/clients/[id]/follow]", err)
    return NextResponse.json({ error: "Could not update the star" }, { status: 500 })
  }
}

async function handlePUT(request: NextRequest, ctx: Ctx) {
  return handle(request, ctx, true)
}

async function handleDELETE(request: NextRequest, ctx: Ctx) {
  return handle(request, ctx, false)
}

export const PUT = withAdminAudit(handlePUT)
export const DELETE = withAdminAudit(handleDELETE)
