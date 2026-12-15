import { NextResponse, type NextRequest } from "next/server"

import { addDaysISO } from "@/lib/dates/civil"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { requireAdmin } from "@/lib/requireRole"
import { LIVE_DAYS_ON_LIST } from "@/lib/workStatus/items"
import { countNextUpdate, listLiveSince, listWorkStatus, workStatusReady } from "@/lib/workStatus/store.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET: every fixes and features item and the last run. Admins only (Q608).
 * `?view=help`: only what the Help panel needs (Q605): items that went live
 * in the last 30 days as What's new notes, and the "next update" count.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const help = request.nextUrl.searchParams.get("view") === "help"
  if (!(await workStatusReady())) {
    return NextResponse.json(help ? { notes: [], nextUpdate: 0 } : { ready: false, items: [], lastRun: null })
  }
  if (help) {
    const since = addDaysISO(getMelbourneTodayISO(), -LIVE_DAYS_ON_LIST)
    const [live, nextUpdate] = await Promise.all([listLiveSince(since), countNextUpdate()])
    return NextResponse.json({
      notes: live.map((l) => ({
        date: l.liveOn,
        text: `Now live: ${l.title}`,
        href: `/admin/fixes-and-features?item=${encodeURIComponent(l.key)}`,
      })),
      nextUpdate,
    })
  }
  return NextResponse.json({ ready: true, ...(await listWorkStatus()) })
}
