import { NextResponse, type NextRequest } from "next/server"

import { getDb } from "@/db"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { undoSeen } from "@/lib/siteWatch/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST { ids }: Undo of Mark seen. Clears only the stamps this person made. Admins only. */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("site_watch"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const b = (await request.json().catch(() => null)) as { ids?: unknown } | null
  const ids = Array.isArray(b?.ids) ? b.ids.map(Number) : []
  if (!ids.length || ids.length > 20000 || !ids.every((i) => Number.isSafeInteger(i) && i > 0)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  const user = gate.session?.user
  const email = String(user?.email ?? "").trim().toLowerCase() || String(user?.sub ?? "admin")
  return NextResponse.json({ undone: await undoSeen(getDb(), ids, email) })
}

export const POST = withAdminAudit(handlePOST)
