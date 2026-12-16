import { NextRequest, NextResponse } from "next/server"

import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { loadChaseList } from "@/lib/finance/monthEnd/chase.server"
import { isMonthEndMonth } from "@/lib/finance/monthEnd/model"
import { requireFinanceAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * FIN5: GET /api/finance/month-end/chase?month=YYYY-MM. Read only, finance
 * admins only, 404 while finance_month_end is off. The "To chase" card: one
 * row per client with every open item and who the chaser goes to.
 */
export async function GET(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("finance_month_end"))) {
    return NextResponse.json({ error: "not_found", message: "Month-end is switched off." }, { status: 404 })
  }
  const today = getMelbourneTodayISO()
  const month = request.nextUrl.searchParams.get("month") ?? today.slice(0, 7)
  if (!isMonthEndMonth(month) || month > today.slice(0, 7)) {
    return NextResponse.json({ error: "invalid_month", message: "month must be YYYY-MM, from 2026-07 to this month." }, { status: 400 })
  }
  try {
    const email = gate.session?.user?.email
    return NextResponse.json(await loadChaseList({ month, todayIso: today, viewerEmail: typeof email === "string" ? email : null }))
  } catch (error) {
    console.error("[finance] chase", { message: error instanceof Error ? error.message : String(error) })
    return NextResponse.json({ error: "load_failed", message: "Could not build the chase list." }, { status: 500 })
  }
}
