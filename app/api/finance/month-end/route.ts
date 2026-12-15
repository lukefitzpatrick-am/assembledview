import { NextRequest, NextResponse } from "next/server"

import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { loadMonthEnd } from "@/lib/finance/monthEnd/load.server"
import { isMonthEndMonth } from "@/lib/finance/monthEnd/model"
import { requireFinanceAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * FIN2: GET /api/finance/month-end?month=YYYY-MM. Read only, finance admins
 * only, 404 while finance_month_end is off. One row per client: the month's
 * steps and the reconciliation from July (financial year start) to the month.
 */
export async function GET(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("finance_month_end"))) {
    return NextResponse.json({ error: "not_found", message: "Month-end is switched off." }, { status: 404 })
  }
  const month = request.nextUrl.searchParams.get("month") ?? getMelbourneTodayISO().slice(0, 7)
  if (!isMonthEndMonth(month) || month > getMelbourneTodayISO().slice(0, 7)) {
    return NextResponse.json({ error: "invalid_month", message: "month must be YYYY-MM, from 2026-07 to this month." }, { status: 400 })
  }
  try {
    const email = gate.session?.user?.email ?? null
    return NextResponse.json(await loadMonthEnd({ month, viewerEmail: typeof email === "string" ? email : null }))
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build month-end."
    return NextResponse.json({ error: "load_failed", message }, { status: 500 })
  }
}
