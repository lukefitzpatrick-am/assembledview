import { NextResponse, type NextRequest } from "next/server"

import { requireAdmin } from "@/lib/requireRole"
import { signingKeyForSync } from "@/lib/security/signingSecretNode"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET: the twice-daily run's key, for an admin to put in the run's network
 * secret once. It only opens /api/cron/work-status. Admins only; not cached.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const key = signingKeyForSync("work-status")
  if (!key) return NextResponse.json({ error: "signing_key_missing", message: "APP_SIGNING_SECRET is not set." }, { status: 409 })
  return NextResponse.json({ key, header: "x-work-status-key" }, { headers: { "Cache-Control": "no-store" } })
}
