/**
 * POST /api/ava/actions/confirm { token }: the person pressed Create on an
 * AVA proposal card (R4). Staff with Tasks access only (admin, and the Codex
 * roles); the token is bound to this session's user. The write is the app's
 * own (lib/ava/actions/*), logged in ava_action_log.
 */
import { NextRequest, NextResponse } from "next/server"

import { confirmAvaAction } from "@/lib/ava/actions/confirm"
import { userHasCodexShadowAccess } from "@/lib/codex/shadowRoles"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const gate = await requireRole(request, "admin")
  if ("response" in gate) return gate.response
  if (!userHasCodexShadowAccess(gate.roles)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 })
  const user = gate.session?.user as { sub?: unknown; email?: unknown } | undefined
  const sub = typeof user?.sub === "string" ? user.sub : ""
  const email = typeof user?.email === "string" ? user.email : ""
  if (!sub || !email) return NextResponse.json({ ok: false, error: "no_identity" }, { status: 403 })
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null
  try {
    const outcome = await confirmAvaAction(body?.token, { sub, email })
    return NextResponse.json(outcome.body, { status: outcome.status })
  } catch (error) {
    console.error("[AVA actions] confirm failed", error)
    return NextResponse.json({ ok: false, error: "failed", message: "The task wasn't created. Try again from Tasks." }, { status: 500 })
  }
}
