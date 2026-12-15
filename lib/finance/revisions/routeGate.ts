/**
 * Route gate for /api/finance/billing-revisions/*:
 * admin (401/403), then the audit user (401 no_user).
 */
import "server-only"

import { NextResponse, type NextRequest } from "next/server"

import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { hasResolvableAuditUserId } from "@/lib/auth/teamMemberAuditId"
import type { RevisionActor } from "@/lib/data/publishBillingRevision"
import { requireFinanceAdmin } from "@/lib/requireRole"

export type RevisionRouteGate = { response: NextResponse } | { sub: string; actor: RevisionActor }

export async function gateBillingRevisionRoute(request: NextRequest): Promise<RevisionRouteGate> {
  const admin = await requireFinanceAdmin(request)
  if ("response" in admin) return { response: admin.response }
  const sub = String((admin.session?.user as { sub?: unknown } | undefined)?.sub ?? "").trim()
  const user = await getCurrentUser(request)
  if (!sub || !user || !hasResolvableAuditUserId(user.id)) {
    return {
      response: NextResponse.json(
        { error: "no_user", message: "Could not resolve user for audit." },
        { status: 401 },
      ),
    }
  }
  return { sub, actor: { teamMemberId: user.id, name: user.name ?? user.email ?? null, email: user.email ?? null } }
}

export async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return null
  }
}
