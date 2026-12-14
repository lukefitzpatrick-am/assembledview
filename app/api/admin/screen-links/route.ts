import { NextResponse, type NextRequest } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import {
  createScreenLink,
  listScreenLinks,
  screenLinkPath,
  screenLinkState,
} from "@/lib/screen/store.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_EXPIRY_DAYS = 3650

function featureOff() {
  return NextResponse.json(
    { error: "feature_off", message: "Turn on Wall screen on Admin > Features first (needs migration 0155)." },
    { status: 409 },
  )
}

/** GET: every wall screen link with its state and path. Admins only. */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("wall_screen"))) return featureOff()
  const now = new Date()
  const links = await listScreenLinks()
  return NextResponse.json({
    links: links.map((l) => ({ ...l, state: screenLinkState(l, now), path: screenLinkPath(l.id) })),
  })
}

/**
 * POST { label, expiresInDays? }: makes a device link (wall screen D6).
 * Admins only. 409 when the signing key is missing (APP_SIGNING_SECRET).
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("wall_screen"))) return featureOff()
  let body: { label?: unknown; expiresInDays?: unknown } | null
  try {
    body = (await request.json()) as typeof body
  } catch {
    body = null
  }
  const label = typeof body?.label === "string" ? body.label.replace(/\s+/g, " ").trim() : ""
  if (label.length < 1 || label.length > 80) {
    return NextResponse.json({ error: "bad_request", message: "Give the link a name of 1 to 80 characters." }, { status: 400 })
  }
  const days = body?.expiresInDays
  if (days != null && (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS)) {
    return NextResponse.json({ error: "bad_request", message: "Expiry is a whole number of days, or none." }, { status: 400 })
  }
  if (screenLinkPath(1) == null) {
    return NextResponse.json(
      { error: "signing_key_missing", message: "APP_SIGNING_SECRET is not set, so links can't be signed." },
      { status: 409 },
    )
  }
  const email = String(gate.session?.user?.email ?? "").trim().toLowerCase() || String(gate.session?.user?.sub ?? "admin")
  const expiresAt = typeof days === "number" ? new Date(Date.now() + days * 86_400_000).toISOString() : null
  const link = await createScreenLink({ label, createdBy: email, expiresAt })
  return NextResponse.json({ link: { ...link, state: screenLinkState(link), path: screenLinkPath(link.id) } }, { status: 201 })
}

export const POST = withAdminAudit(handlePOST)
