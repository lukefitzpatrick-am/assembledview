import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { insertSignoff, loadMonthEnd } from "@/lib/finance/monthEnd/load.server"
import { checkSignoff, isMonthEndMonth, SIGNOFF_ROLES, type SignoffRole } from "@/lib/finance/monthEnd/model"
import { requireFinanceAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * FIN2: POST /api/finance/month-end/signoff { clientId, month, role }.
 * Finance admins only. Rebuilds the reconciliation on the server and signs
 * only when every campaign is within $1 or explained (Q440). The owner signs
 * first, then a different person as finance lead. Insert-only (0164).
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("finance_month_end"))) {
    return NextResponse.json({ error: "not_found", message: "Month-end is switched off." }, { status: 404 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const clientId = Number(body?.clientId)
  const month = body?.month
  const role = body?.role as SignoffRole
  if (!Number.isSafeInteger(clientId) || clientId <= 0 || !isMonthEndMonth(month) || month > getMelbourneTodayISO().slice(0, 7) || !SIGNOFF_ROLES.includes(role)) {
    return NextResponse.json(
      { error: "invalid_body", message: "Send clientId, month (YYYY-MM, 2026-07 to this month) and role (owner or finance_lead)." },
      { status: 400 },
    )
  }
  const user = gate.session?.user
  const email = typeof user?.email === "string" ? user.email : ""
  if (!email) return NextResponse.json({ error: "no_email", message: "Your sign-in has no email address." }, { status: 403 })

  try {
    const view = await loadMonthEnd({ month, viewerEmail: email })
    if (!view.signoffsReady) {
      return NextResponse.json({ error: "not_ready", message: "Sign-offs need SQL 0164 run first." }, { status: 409 })
    }
    const row = view.rows.find((r) => r.clientId === clientId)
    const check = checkSignoff(row, role, email)
    if (!check.ok || !row) return NextResponse.json({ error: "not_allowed", message: check.ok ? "" : check.message }, { status: 409 })
    await insertSignoff({
      clientId,
      month,
      fromMonth: view.fromMonth,
      role,
      signerEmail: email,
      signerName: typeof user?.name === "string" ? user.name : null,
      bookedCents: row.bookedCents,
      billedCents: row.billedCents,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    // Unique (month, client, role): the same sign-off landed first, for example a double click.
    const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code
    if (code === "23505") return NextResponse.json({ error: "already_signed", message: "That sign-off is already recorded." }, { status: 409 })
    const message = error instanceof Error ? error.message : "Could not save the sign-off."
    return NextResponse.json({ error: "save_failed", message }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
