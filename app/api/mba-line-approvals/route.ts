import { NextRequest, NextResponse } from "next/server"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { readMbaLineApprovals } from "@/lib/data/readApprovals"
import { writeMbaLineApprovals } from "@/lib/data/writeApprovals"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"

/**
 * GET /api/mba-line-approvals?mba_number=&media_plan_version=
 * Reads Postgres `mba_line_approvals`.
 * Absence of rows = all approved. 404 upstream → { lines: [], available: false }.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser(request)
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const mbaNumber = request.nextUrl.searchParams.get("mba_number")
    const version = request.nextUrl.searchParams.get("media_plan_version")
    if (!mbaNumber || version == null || String(version).trim() === "") {
      return NextResponse.json(
        { error: "mba_number and media_plan_version are required" },
        { status: 400 }
      )
    }

    const mediaPlanVersion = Number(version)
    if (!Number.isFinite(mediaPlanVersion)) {
      return NextResponse.json(
        { error: "media_plan_version must be a number" },
        { status: 400 }
      )
    }

    const access = await checkClientMbaAccess(request, mbaNumber)
    if (!access.ok) return access.response

    const result = await readMbaLineApprovals(mbaNumber, mediaPlanVersion)
    if (!result.ok) {
      return NextResponse.json(
        { lines: [], available: false, error: result.error },
        { status: 503 }
      )
    }
    if (!result.available) {
      return NextResponse.json({ lines: [], available: false })
    }
    return NextResponse.json({ lines: result.lines, available: true })
  } catch (error) {
    console.error("[api/mba-line-approvals GET]", error)
    return NextResponse.json(
      { lines: [], available: false, error: "Failed to load mba_line_approvals" },
      { status: 503 }
    )
  }
}

/**
 * PATCH /api/mba-line-approvals
 * Body: { mba_number, media_plan_version, lines:[{ line_item_id, media_type, approved }] }
 * Writes Postgres.
 */
async function handlePATCH(request: NextRequest) {
  try {
    // Clients never write billing: staff only, before anything is read or written.
    const gate = await requireFinanceAdmin(request)
    if ("response" in gate) return gate.response

    const user = await getCurrentUser(request)
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    if (!body?.mba_number || body.media_plan_version == null) {
      return NextResponse.json(
        { error: "mba_number and media_plan_version are required" },
        { status: 400 }
      )
    }
    if (!Array.isArray(body.lines)) {
      return NextResponse.json({ error: "lines array is required" }, { status: 400 })
    }

    const mbaNumber = String(body.mba_number)
    const access = await checkClientMbaAccess(request, mbaNumber)
    if (!access.ok) return access.response

    const result = await writeMbaLineApprovals({
      mbaNumber,
      mediaPlanVersion: Number(body.media_plan_version),
      lines: body.lines,
    })

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          available: false,
          ...(result.upstream !== undefined ? { upstream: result.upstream } : {}),
        },
        { status: result.status }
      )
    }

    return NextResponse.json({ ok: true, available: true, data: result.data })
  } catch (error) {
    console.error("[api/mba-line-approvals PATCH]", error)
    return NextResponse.json(
      { error: "Failed to patch mba_line_approvals", available: false },
      { status: 500 }
    )
  }
}

export const PATCH = withAdminAudit(handlePATCH)
