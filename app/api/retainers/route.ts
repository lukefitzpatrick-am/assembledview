import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { amountInput, intOrNull, isFrequency, isMonth, textOrNull } from "@/lib/finance/retainers/input"
import { createRetainer, listRetainers } from "@/lib/finance/retainers/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Retainers (R2, Q240-249, Q736). Admins only; clients never see or edit billing.
 *   GET   every retainer with its terms and amount history ({ ready: false } before SQL 0178)
 *   POST  { clientId, label?, startMonth, endMonth?, billingFrequency, amount, atRisk?, noticeDays?, rollsOver, reviewEveryMonths?, note?, reason }
 * Amounts are dollars ex GST per billing period (a month, quarter or year).
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  try {
    const retainers = await listRetainers()
    return NextResponse.json(retainers ? { ready: true, retainers } : { ready: false, retainers: [] })
  } catch (err) {
    console.error("[api/retainers GET]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ error: "Send the retainer as JSON." }, { status: 400 })
  const clientId = intOrNull(b.clientId, 1, Number.MAX_SAFE_INTEGER)
  const reason = textOrNull(b.reason, 1000)
  const endMonth = b.endMonth == null || b.endMonth === "" ? null : b.endMonth
  const amount = amountInput(b)
  if (!clientId || !isMonth(b.startMonth) || !isFrequency(b.billingFrequency) || !reason) {
    return NextResponse.json({ error: "Client, first month, billing frequency and a reason are needed." }, { status: 400 })
  }
  if (endMonth !== null && (!isMonth(endMonth) || endMonth < b.startMonth)) {
    return NextResponse.json({ error: "The last month must be a month on or after the first." }, { status: 400 })
  }
  if (typeof amount === "string") return NextResponse.json({ error: amount }, { status: 400 })
  try {
    const out = await createRetainer(
      {
        clientId,
        label: textOrNull(b.label, 120) ?? "Media retainer",
        startMonth: b.startMonth,
        endMonth,
        billingFrequency: b.billingFrequency,
        ...amount,
        noticeDays: intOrNull(b.noticeDays, 0, 3650),
        rollsOver: b.rollsOver !== false,
        reviewEveryMonths: intOrNull(b.reviewEveryMonths, 1, 120),
        note: textOrNull(b.note, 2000),
        reason,
      },
      actor,
    )
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    return NextResponse.json({ ok: true, id: out.id }, { status: 201 })
  } catch (err) {
    console.error("[api/retainers POST]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
