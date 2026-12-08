/** Q88: after the route's own `requireRole(request, "admin")`, the rest of every My list gate: switch ava_inbox_scan, the Q105 pilot, the session's own email. */
import "server-only"

import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"

import { getDb } from "@/db"
import { migrationMarkers } from "@/db/schema"
import { isFeatureOn } from "@/lib/features/server"
import type { requireRole } from "@/lib/requireRole"

import { myListOpenTo } from "./pilot"

type Staff = Extract<Awaited<ReturnType<typeof requireRole>>, { session?: unknown; roles: unknown }>

const OFF = () => ({ response: NextResponse.json({ error: "off" }, { status: 404 }) })

export async function myListOwner(gate: Staff): Promise<{ me: string } | { response: NextResponse }> {
  if (!(await isFeatureOn("ava_inbox_scan"))) return OFF()
  const email = gate.session?.user?.email
  const me = typeof email === "string" ? email.trim().toLowerCase() : ""
  if (!me) return { response: NextResponse.json({ error: "I can't tell who you are." }, { status: 401 }) }
  const [marker] = await getDb()
    .select({ appliedAt: migrationMarkers.appliedAt })
    .from(migrationMarkers)
    .where(eq(migrationMarkers.key, "0137_ava_inbox_suggestions"))
    .limit(1)
  return myListOpenTo(me, marker?.appliedAt ?? null) ? { me } : OFF()
}
