import { NextRequest, NextResponse } from "next/server"

import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { buildNames, bulkSheetCsv, checkBuild } from "@/lib/meta/builder"
import { readMetaBuild, readMetaBuildPlan, readMetaProfile } from "@/lib/meta/builderStore.server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"

/**
 * Meta ad builder phase 1 (Q755): the saved build as a Meta Ads Manager bulk
 * import sheet, everything paused. Refused while the build has errors. Read
 * only. Staff only: admin, and never a client.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const mbaNumber = parseMbaNumber((await params).mba_number)?.toLowerCase()
  if (!mbaNumber) return invalidMbaNumberResponse()
  const auth = await requireRole(request, ["admin"])
  if ("response" in auth) return auth.response
  if (auth.roles.includes("client")) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  try {
    const [plan, build, profile] = await Promise.all([readMetaBuildPlan(mbaNumber), readMetaBuild(mbaNumber), readMetaProfile()])
    if (!plan || !build) return NextResponse.json({ error: "no_build" }, { status: 404 })
    const names = buildNames(build.spec, plan.globals, plan.lines)
    const errors = checkBuild(build.spec, plan.lines, names).filter((i) => i.level === "error")
    if (errors.length) return NextResponse.json({ error: "build_has_errors", count: errors.length }, { status: 422 })
    return new NextResponse(bulkSheetCsv(build.spec, names, profile.settings), {
      headers: {
        ...FILE_RESPONSE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": contentDisposition("attachment", `${mbaNumber}-meta-bulk-import.csv`),
        "Cache-Control": "no-store",
      },
    })
  } catch (err) {
    console.error("[api/mediaplans/meta-ads/bulk-sheet] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
