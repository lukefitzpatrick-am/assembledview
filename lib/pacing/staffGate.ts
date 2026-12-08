import "server-only"

import { NextRequest, NextResponse } from "next/server"

import { normaliseEmail } from "@/lib/email/address"
import { canSeeRelabelNav } from "@/lib/nav/routeManifest"
import { requireRole } from "@/lib/requireRole"

export type PacingStaff = { email: string; name: string | null }

/**
 * Staff only (admin and not client, `canSeeRelabelNav`): Mark as actioned,
 * page opens and My campaigns. A client never reaches them. Needs an email.
 */
export async function requirePacingStaff(request: NextRequest): Promise<PacingStaff | { response: NextResponse }> {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate
  if (!canSeeRelabelNav(gate.roles)) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
  const email = normaliseEmail(gate.session?.user?.email)
  if (!email) return { response: NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 }) }
  const name = gate.session?.user?.name
  return { email, name: typeof name === "string" && name.trim() ? name.trim() : null }
}
