import { NextRequest, NextResponse } from "next/server"

import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { metaGraphToken } from "@/lib/meta/graph.server"
import { runMetaSettingsCheck } from "@/lib/meta/settingsCheck.server"
import { requireRole } from "@/lib/requireRole"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Meta ad builder phase 0: read the plan's campaigns, ad sets and ads from the
 * client's Meta ad accounts and list settings that differ from Assembled
 * defaults. Read only, nothing is saved or written to Meta. Staff only: admin,
 * and never a client (C-455), like the trafficking page.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const mbaNumber = parseMbaNumber((await params).mba_number)
  if (!mbaNumber) return invalidMbaNumberResponse()

  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response
  if (gate.roles.includes("client")) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  if (!(await isFeatureOn("meta_settings_check"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  const token = metaGraphToken()
  // The card asks first, so it shows only once the Meta token is set (no Meta call).
  if (request.nextUrl.searchParams.get("probe") === "1") return NextResponse.json({ configured: token != null })
  if (!token) return NextResponse.json({ error: "not_configured", missing: ["META_SYSTEM_USER_TOKEN"] }, { status: 503 })

  try {
    return NextResponse.json(await runMetaSettingsCheck(token, mbaNumber.toLowerCase()))
  } catch (err) {
    console.error("[api/mediaplans/meta-settings-check] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
