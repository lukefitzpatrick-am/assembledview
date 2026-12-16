import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { amountInput, intOrNull, isFrequency, isMonth, textOrNull } from "@/lib/finance/retainers/input"
import { addRetainerAmount, archiveRetainer, updateRetainerTerms } from "@/lib/finance/retainers/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * One retainer (R2). Admins only.
 *   POST { action: "amount", fromMonth, amount, atRisk?, reason }   new dated amount (Q245: never an invoiced month)
 *   POST { action: "terms", endMonth|null, billingFrequency, noticeDays?, rollsOver, reviewEveryMonths?, note? }
 *   POST { action: "archive" }                                      bills nothing from then on; nothing deleted
 */
async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Retainer not found." }, { status: 404 })
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  try {
    let out
    if (b?.action === "amount") {
      const amount = amountInput(b)
      const reason = textOrNull(b.reason, 1000)
      if (!isMonth(b.fromMonth) || !reason) return NextResponse.json({ error: "The first month and a reason are needed." }, { status: 400 })
      if (typeof amount === "string") return NextResponse.json({ error: amount }, { status: 400 })
      out = await addRetainerAmount(id, { fromMonth: b.fromMonth, ...amount, reason }, actor)
    } else if (b?.action === "terms") {
      const endMonth = b.endMonth == null || b.endMonth === "" ? null : b.endMonth
      if ((endMonth !== null && !isMonth(endMonth)) || !isFrequency(b.billingFrequency)) {
        return NextResponse.json({ error: "A last month (or none) and a billing frequency are needed." }, { status: 400 })
      }
      out = await updateRetainerTerms(id, {
        endMonth,
        billingFrequency: b.billingFrequency,
        noticeDays: intOrNull(b.noticeDays, 0, 3650),
        rollsOver: b.rollsOver !== false,
        reviewEveryMonths: intOrNull(b.reviewEveryMonths, 1, 120),
        note: textOrNull(b.note, 2000),
      })
    } else if (b?.action === "archive") {
      out = await archiveRetainer(id, actor)
    } else {
      return NextResponse.json({ error: "action must be amount, terms or archive." }, { status: 400 })
    }
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/retainers/[id] POST]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
