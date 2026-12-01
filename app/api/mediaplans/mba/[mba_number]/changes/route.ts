import { NextRequest, NextResponse } from "next/server"

import { readPlanVersionChanges } from "@/lib/data/readPlanVersionChanges"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"
export const revalidate = 0

/**
 * GET /api/mediaplans/mba/[mba_number]/changes?version=N — what changed in
 * saved version N since the saved version before it (no version: the newest).
 * Staff only, like the edit page: it shows every saved version, published or
 * not, so a client (who sees published versions only) must not reach it.
 * Reads only.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ mba_number: string }> },
) {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response

  const { mba_number: raw } = await params
  const mbaNumber = parseMbaNumber(raw)
  if (!mbaNumber) return invalidMbaNumberResponse()

  const param = new URL(request.url).searchParams.get("version")
  const versionNumber = param == null || param === "" ? null : Number(param)
  if (versionNumber != null && (!Number.isInteger(versionNumber) || versionNumber < 1)) {
    return NextResponse.json({ error: "version must be a positive whole number" }, { status: 400 })
  }

  try {
    const result = await readPlanVersionChanges(mbaNumber, versionNumber)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    const { ok: _ok, ...body } = result
    void _ok
    const response = NextResponse.json(body)
    response.headers.set("Cache-Control", "no-store, max-age=0")
    return response
  } catch (error) {
    console.error("[api/mediaplans/mba/[mba_number]/changes GET]", error)
    return NextResponse.json({ error: "Failed to read plan changes" }, { status: 500 })
  }
}
