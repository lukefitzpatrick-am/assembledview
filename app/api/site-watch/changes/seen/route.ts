import { NextResponse, type NextRequest } from "next/server"

import { getDb } from "@/db"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { markGroupSeen } from "@/lib/siteWatch/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const SEVERITIES = new Set(["critical", "high", "medium", "low"])
const CATEGORIES = new Set(["technical", "tracking", "content", "visual"])

/**
 * POST { siteId, category, field, severity, key, upTo }: marks one grouped
 * Roz change seen (Q416), up to the last time the page showed it. Admins only.
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("site_watch"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const siteId = Number(b?.siteId)
  const { category, field, severity, key, upTo } = (b ?? {}) as Record<string, unknown>
  if (
    !Number.isSafeInteger(siteId) || siteId <= 0 ||
    typeof category !== "string" || !CATEGORIES.has(category) ||
    typeof severity !== "string" || !SEVERITIES.has(severity) ||
    typeof field !== "string" || !field || field.length > 100 ||
    typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key) ||
    typeof upTo !== "string" || Number.isNaN(Date.parse(upTo))
  ) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  const user = gate.session?.user
  const email = String(user?.email ?? "").trim().toLowerCase() || String(user?.sub ?? "admin")
  const name = String(user?.name ?? "").trim() || email
  const ids = await markGroupSeen(getDb(), { siteId, category, field, severity, key, upTo }, { email, name })
  return NextResponse.json({ marked: ids.length, ids })
}

export const POST = withAdminAudit(handlePOST)
