import { NextResponse, type NextRequest } from "next/server"

import { listErrorEvents } from "@/lib/errors/errorEvents.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET: the errors staff hit in the last 7 days (`?days=` 1 to 30), newest
 * first. Admins only (Q864). `ready: false` until SQL 0189 is run.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const asked = Number(request.nextUrl.searchParams.get("days") ?? 7)
  const days = Number.isInteger(asked) ? Math.min(30, Math.max(1, asked)) : 7
  const events = await listErrorEvents(days)
  return NextResponse.json(
    events === null ? { ready: false, days, events: [] } : { ready: true, days, events },
    { headers: { "Cache-Control": "no-store" } },
  )
}
