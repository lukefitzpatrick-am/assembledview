/** Q88: the gate every My list route shares: staff, switch ava_inbox_scan, the session's own email. */
import "server-only"

import { NextResponse, type NextRequest } from "next/server"

import { isFeatureOn } from "@/lib/features/server"
import { requireRole } from "@/lib/requireRole"

export async function myListGate(request: NextRequest): Promise<{ me: string } | { response: NextResponse }> {
  const gate = await requireRole(request, "admin")
  if ("response" in gate) return gate
  if (!(await isFeatureOn("ava_inbox_scan"))) return { response: NextResponse.json({ error: "off" }, { status: 404 }) }
  const email = gate.session?.user?.email
  const me = typeof email === "string" ? email.trim().toLowerCase() : ""
  if (!me) return { response: NextResponse.json({ error: "I can't tell who you are." }, { status: 401 }) }
  return { me }
}
