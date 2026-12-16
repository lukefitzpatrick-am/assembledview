import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { hasResolvableAuditUserId } from "@/lib/auth/teamMemberAuditId"
import { addPurchaseOrder, archivePurchaseOrder } from "@/lib/finance/billingProfileStore.server"
import { parsePurchaseOrderInput } from "@/lib/finance/financeOwners"
import { requireFinanceAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * FIN4 PO register. POST adds a client PO; PATCH { id, archive: true } archives
 * one (never deleted). Finance admins only. 409 not_ready until 0183 has run.
 * The list itself comes with GET /api/finance/owners.
 */
async function actor(request: NextRequest) {
  const user = await getCurrentUser(request)
  return {
    id: user && hasResolvableAuditUserId(user.id) ? user.id : null,
    name: user?.name ?? user?.email ?? null,
  }
}

async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const parsed = parsePurchaseOrderInput(await readJson(request))
  if (!parsed.ok) return NextResponse.json({ error: "invalid_body", message: parsed.message }, { status: 400 })
  const result = await addPurchaseOrder(parsed.value, await actor(request))
  if (!result.ok) return NextResponse.json({ error: result.error, message: result.message }, { status: result.status })
  return NextResponse.json({ ok: true, id: result.id })
}

async function handlePATCH(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const body = (await readJson(request)) as { id?: unknown; archive?: unknown } | undefined
  const id = Number(body?.id)
  if (!Number.isSafeInteger(id) || id <= 0 || body?.archive !== true) {
    return NextResponse.json({ error: "invalid_body", message: "Send { id, archive: true }." }, { status: 400 })
  }
  const result = await archivePurchaseOrder(id, await actor(request))
  if (!result.ok) return NextResponse.json({ error: result.error, message: result.message }, { status: result.status })
  return NextResponse.json({ ok: true })
}

export const POST = withAdminAudit(handlePOST)
export const PATCH = withAdminAudit(handlePATCH)
