import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { parseMetaSettings } from "@/lib/meta/builder"
import { saveMetaProfile } from "@/lib/meta/builderStore.server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * Meta ad builder (Q753): admins edit the "Assembled defaults" profile. The
 * builder's GET returns it. Staff only: admin, and never a client.
 */
async function handlePUT(request: NextRequest) {
  const auth = await requireRole(request, ["admin"])
  if ("response" in auth) return auth.response
  if (auth.roles.includes("client")) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const settings = parseMetaSettings(((await request.json().catch(() => null)) as { settings?: unknown } | null)?.settings)
  if (!settings) return NextResponse.json({ error: "invalid_settings" }, { status: 400 })
  try {
    const saved = await saveMetaProfile(settings, String(auth.session?.user?.email ?? "").trim().toLowerCase())
    if (saved === "missing_table") return NextResponse.json({ error: "missing_table", sql: "0180" }, { status: 503 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/admin/meta-defaults] save failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export const PUT = withAdminAudit(handlePUT)
