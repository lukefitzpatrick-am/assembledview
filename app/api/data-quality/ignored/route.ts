import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { ignoreName, restoreIgnoredName } from "@/lib/dataQuality/ignoredNames.server"
import { isFeatureOn } from "@/lib/features/server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

const Body = z.object({
  channel: z.string().trim().min(1).max(200),
  platformEntityId: z.string().trim().min(1).max(500),
  name: z.string().trim().max(1000).nullable().optional(),
  reason: z.string().trim().min(1).max(1000),
})

/** Admin and switch gate shared by both methods; the actor's email, or a response. */
async function gate(request: NextRequest): Promise<{ email: string } | { response: NextResponse }> {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin
  if (!(await isFeatureOn("data_quality_queue"))) return { response: NextResponse.json({ error: "not_found" }, { status: 404 }) }
  const email = typeof admin.session?.user?.email === "string" ? admin.session.user.email.trim() : ""
  return email ? { email } : { response: NextResponse.json({ error: "unauthorised" }, { status: 401 }) }
}

/**
 * Q464 "Not ours, ignore": hides one platform name from Data quality > Sources
 * and the sweep, with a reason. Any admin (Q465). Switch off: 404. Before
 * migration 0166: 503.
 */
async function handlePOST(request: NextRequest) {
  const g = await gate(request)
  if ("response" in g) return g.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", fieldErrors: parsed.error.flatten().fieldErrors }, { status: 400 })
  }
  try {
    const result = await ignoreName({ ...parsed.data, name: parsed.data.name || null }, g.email)
    if (result === "no table") return NextResponse.json({ error: "not_ready" }, { status: 503 })
    return NextResponse.json({ ok: true, ignored: result === "already ignored" ? null : result })
  } catch (err) {
    console.error("[api/data-quality/ignored] ignore failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

/** Restore (`?id=`): the name shows again; the row stays as history. No live ignore with that id: 404. */
async function handleDELETE(request: NextRequest) {
  const g = await gate(request)
  if ("response" in g) return g.response
  const id = Number(request.nextUrl.searchParams.get("id"))
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "invalid_id" }, { status: 400 })
  try {
    if (!(await restoreIgnoredName(id, g.email))) return NextResponse.json({ error: "not_found" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/data-quality/ignored] restore failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
export const DELETE = withAdminAudit(handleDELETE)
