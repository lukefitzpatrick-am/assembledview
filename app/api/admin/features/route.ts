import { NextResponse, type NextRequest } from "next/server"

import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { readCodexAvaSpend } from "@/lib/codex/avaSpend"
import { buildFeaturePageModel } from "@/lib/features/pageModel"
import { featureDefinition } from "@/lib/features/registry"
import { readFeatureStates, readFeatureSwitchEvents, setFeatureSwitch } from "@/lib/features/server"
import { requireAdmin, requireFinanceAdmin } from "@/lib/requireRole"
import { signingKeySource } from "@/lib/security/signingSecret"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET: every feature switch (value, where it comes from, last change), the
 * change history and the signing key status. Admins only.
 * POST { key, enabled, note? }: sets a switch. Admins; finance switches need
 * finance admin. 409 SWITCH_DEPENDENCY (with a
 * message naming them) to turn a switch on while a requirement is off, or off
 * while a switch that requires it is on (S16). Takes effect on this instance
 * at once and on the others within a minute.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  try {
    // requireFinanceAdmin is the same admin role check today (lib/requireRole.ts),
    // so an admin may toggle finance switches too. Kept separate so it can narrow.
    const financeAdmin = true
    const [{ ready, states, markers }, events, codexAvaSpend] = await Promise.all([
      readFeatureStates(),
      readFeatureSwitchEvents(50),
      // Codex phase 4 (P4-D6): AVA spend on Tasks drafts and briefs this month. Null before 0133 or on a read failure.
      readCodexAvaSpend().catch(() => null),
    ])
    return NextResponse.json({
      ready,
      groups: buildFeaturePageModel({ ready, states, markers, roles: { admin: true, financeAdmin } }),
      events,
      codex_ava_spend: codexAvaSpend,
      signing: [
        { purpose: "view-as", label: "View as client", source: signingKeySource("view-as") },
        { purpose: "billing-revision-preview", label: "Billing revision and true-up previews", source: signingKeySource("billing-revision-preview") },
        { purpose: "ava-taint", label: "Ava captured-content marker", source: signingKeySource("ava-taint") },
        { purpose: "m365-token", label: "Tasks Microsoft 365 token encryption", source: signingKeySource("m365-token") },
        { purpose: "wall-screen", label: "Wall screen links", source: signingKeySource("wall-screen") },
        { purpose: "work-status", label: "Fixes and features update key", source: signingKeySource("work-status") },
      ],
    })
  } catch (error) {
    console.error("GET /api/admin/features", error)
    return NextResponse.json({ error: "Could not load the feature switches." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  let body: { key?: unknown; enabled?: unknown; note?: unknown } | null
  try {
    body = (await request.json()) as typeof body
  } catch {
    body = null
  }
  const key = typeof body?.key === "string" ? body.key : ""
  const def = featureDefinition(key)
  // Role first, so a non-admin learns nothing about the keys.
  const gate = def?.toggleRole === "finance_admin" ? await requireFinanceAdmin(request) : await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!def || typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "bad_request", message: "Send key and enabled (true or false)." }, { status: 400 })
  }
  if (body.note != null && typeof body.note !== "string") {
    return NextResponse.json({ error: "bad_request", message: "note must be text." }, { status: 400 })
  }
  try {
    const user = await getCurrentUser(request)
    const out = await setFeatureSwitch({
      key,
      enabled: body.enabled,
      note: typeof body.note === "string" ? body.note : null,
      actor: { id: user?.id ?? null, name: user?.name || user?.email || null },
    })
    if (!out.ok) return NextResponse.json({ error: out.code, message: out.message }, { status: out.status })
    return NextResponse.json(out)
  } catch (error) {
    console.error("POST /api/admin/features", error)
    return NextResponse.json({ error: "Could not change the switch." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
