import { NextRequest, NextResponse } from "next/server"

import { listOpenDataQualityItems } from "@/lib/dataQuality/items.server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * S17: every open Data quality item. Staff only: `admin` is the only staff
 * role and the only unscoped one; a client (or an admin viewing as a client)
 * gets 403.
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  try {
    return NextResponse.json({ items: await listOpenDataQualityItems() })
  } catch (err) {
    console.error("[api/data-quality] list failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
