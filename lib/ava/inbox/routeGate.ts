/** Q88: after the route's own `requireRole(request, "admin")`, the rest of every My list gate: switch ava_inbox_scan, the Q105 pilot, the session's own email. */
import "server-only"

import { NextResponse } from "next/server"

import { isFeatureOn } from "@/lib/features/server"
import type { requireRole } from "@/lib/requireRole"

import { myListOpenTo } from "./pilot"
import { firstReadAt } from "./repo"

type Staff = Extract<Awaited<ReturnType<typeof requireRole>>, { session?: unknown; roles: unknown }>

const OFF = () => ({ response: NextResponse.json({ error: "off" }, { status: 404 }) })

/** Switch on and the Q105 pilot open to this (lower-case) email. */
export async function isMyListOpenFor(me: string): Promise<boolean> {
  return (await isFeatureOn("ava_inbox_scan")) && myListOpenTo(me, await firstReadAt())
}

export async function myListOwner(gate: Staff): Promise<{ me: string } | { response: NextResponse }> {
  const email = gate.session?.user?.email
  const me = typeof email === "string" ? email.trim().toLowerCase() : ""
  if (!me) return { response: NextResponse.json({ error: "I can't tell who you are." }, { status: 401 }) }
  return (await isMyListOpenFor(me)) ? { me } : OFF()
}
