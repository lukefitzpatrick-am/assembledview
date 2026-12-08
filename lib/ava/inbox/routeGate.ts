/** Q88: after the route's own `requireRole(request, "admin")`, the rest of every My list gate: switch ava_inbox_scan, the session's own email. */
import "server-only"

import { NextResponse } from "next/server"

import { isFeatureOn } from "@/lib/features/server"
import type { requireRole } from "@/lib/requireRole"

type Staff = Extract<Awaited<ReturnType<typeof requireRole>>, { session?: unknown; roles: unknown }>

export async function myListOwner(gate: Staff): Promise<{ me: string } | { response: NextResponse }> {
  if (!(await isFeatureOn("ava_inbox_scan"))) return { response: NextResponse.json({ error: "off" }, { status: 404 }) }
  const email = gate.session?.user?.email
  const me = typeof email === "string" ? email.trim().toLowerCase() : ""
  if (!me) return { response: NextResponse.json({ error: "I can't tell who you are." }, { status: 401 }) }
  return { me }
}
