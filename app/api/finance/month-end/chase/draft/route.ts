import { NextRequest, NextResponse } from "next/server"

import { saveOutlookDraft } from "@/lib/ava/actions/mailDraft"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { chaseEmail } from "@/lib/finance/monthEnd/chase"
import { loadChaseList } from "@/lib/finance/monthEnd/chase.server"
import { isMonthEndMonth } from "@/lib/finance/monthEnd/model"
import { requireFinanceAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * FIN5: POST /api/finance/month-end/chase/draft { month, clientId }. Finance
 * admins only. Rebuilds the client's chase items on the server and saves the
 * chaser into the caller's own Outlook Drafts. Never sends (Q772) and saves
 * nothing in AV: Outlook's Sent folder is the record.
 */
export async function POST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("finance_month_end"))) {
    return NextResponse.json({ error: "not_found", message: "Month-end is switched off." }, { status: 404 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const clientId = Number(body?.clientId)
  const month = body?.month
  const today = getMelbourneTodayISO()
  if (!Number.isSafeInteger(clientId) || clientId <= 0 || !isMonthEndMonth(month) || month > today.slice(0, 7)) {
    return NextResponse.json({ error: "invalid_body", message: "Send clientId and month (YYYY-MM, 2026-07 to this month)." }, { status: 400 })
  }
  try {
    const view = await loadChaseList({ month, todayIso: today })
    if (view.abovePlanFailed) {
      return NextResponse.json(
        { error: "above_plan_unavailable", message: "The above-plan check could not load, so the email would miss items. Try again in a minute." },
        { status: 503 },
      )
    }
    const client = view.clients.find((c) => c.clientId === clientId)
    if (!client) return NextResponse.json({ error: "nothing_to_chase", message: "This client has nothing to chase now." }, { status: 409 })
    if (client.to.length === 0) {
      return NextResponse.json(
        { error: "no_recipient", message: "No account lead, plan publisher or finance owner to send this to. Set a finance owner on Billing profiles." },
        { status: 409 },
      )
    }
    const draft = await saveOutlookDraft({ to: client.to, cc: client.cc, ...chaseEmail(client, month) }, request)
    // The writer's refusals are worded for AVA's card; the fix is the same here: connect Microsoft 365 in Tasks.
    if (!draft.ok) {
      const message = /Sign in again/.test(draft.error)
        ? "Sign in again, then press Draft email."
        : /Connect Microsoft 365/.test(draft.error)
          ? "Connect Microsoft 365 in Tasks (allow drafts), then press Draft email again."
          : draft.error
      return NextResponse.json({ error: "draft_failed", message }, { status: 502 })
    }
    return NextResponse.json({ ok: true, webLink: draft.webLink })
  } catch (error) {
    console.error("[finance] chase", { message: error instanceof Error ? error.message : String(error) })
    return NextResponse.json({ error: "draft_failed", message: "Could not save the draft." }, { status: 500 })
  }
}
