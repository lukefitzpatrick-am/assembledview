import { NextResponse, type NextRequest } from "next/server"

import { getDb } from "@/db"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { setSiteEnabled } from "@/lib/siteWatch/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** PATCH { enabled }: Roz tracks a site again, or stops (its history stays). Admins only. */
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("site_watch"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const id = Number((await params).id)
  const body = (await request.json().catch(() => null)) as { enabled?: unknown } | null
  if (!Number.isSafeInteger(id) || id <= 0 || typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  if (!(await setSiteEnabled(getDb(), id, body.enabled))) return NextResponse.json({ error: "not_found" }, { status: 404 })
  return NextResponse.json({ id, enabled: body.enabled })
}

export const PATCH = withAdminAudit(handlePATCH)
