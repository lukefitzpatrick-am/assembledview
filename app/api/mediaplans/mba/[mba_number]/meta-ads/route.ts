import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { parseBuildSpec } from "@/lib/meta/builder"
import { readMetaBuild, readMetaBuildPlan, readMetaProfile, saveMetaBuild } from "@/lib/meta/builderStore.server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * Meta ad builder phase 1: the plan's Meta lines, the saved build and the
 * Assembled defaults (GET), and saving the build (PUT). Nothing is sent to
 * Meta. Staff only: admin, and never a client (C-455), like the trafficking page.
 */
async function gate(request: NextRequest, raw: string): Promise<{ response: Response } | { mbaNumber: string; email: string }> {
  const mbaNumber = parseMbaNumber(raw)?.toLowerCase()
  if (!mbaNumber) return { response: invalidMbaNumberResponse() }
  const auth = await requireRole(request, ["admin"])
  if ("response" in auth) return { response: auth.response }
  if (auth.roles.includes("client")) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
  const email = String(auth.session?.user?.email ?? "").trim().toLowerCase()
  return { mbaNumber, email }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const g = await gate(request, (await params).mba_number)
  if ("response" in g) return g.response
  try {
    const [plan, build, profile] = await Promise.all([readMetaBuildPlan(g.mbaNumber), readMetaBuild(g.mbaNumber), readMetaProfile()])
    if (!plan) return NextResponse.json({ error: "no_published_version" }, { status: 404 })
    return NextResponse.json({ mbaNumber: g.mbaNumber, plan, build: build ?? null, tablesReady: build !== undefined, profile })
  } catch (err) {
    console.error("[api/mediaplans/meta-ads] read failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

async function handlePUT(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const g = await gate(request, (await params).mba_number)
  if ("response" in g) return g.response
  const body = (await request.json().catch(() => null)) as { spec?: unknown; versionNumber?: unknown } | null
  const spec = parseBuildSpec(body?.spec)
  const versionNumber = Number(body?.versionNumber)
  if (!spec || !Number.isInteger(versionNumber) || versionNumber <= 0) {
    return NextResponse.json({ error: "invalid_build" }, { status: 400 })
  }
  try {
    const saved = await saveMetaBuild(g.mbaNumber, spec, versionNumber, g.email)
    if (saved === "missing_table") return NextResponse.json({ error: "missing_table", sql: "0180" }, { status: 503 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/mediaplans/meta-ads] save failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export const PUT = withAdminAudit(handlePUT)
