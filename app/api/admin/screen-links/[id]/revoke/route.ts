import { NextResponse, type NextRequest } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { revokeScreenLink } from "@/lib/screen/store.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST: revokes a wall screen link at once (wall screen D6). Admins only. */
async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("wall_screen"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const { id: raw } = await params
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "bad_request" }, { status: 400 })
  const email = String(gate.session?.user?.email ?? "").trim().toLowerCase() || String(gate.session?.user?.sub ?? "admin")
  const ok = await revokeScreenLink(id, email)
  if (!ok) return NextResponse.json({ error: "not_found", message: "No active link with that id." }, { status: 404 })
  return NextResponse.json({ revoked: id })
}

export const POST = withAdminAudit(handlePOST)
