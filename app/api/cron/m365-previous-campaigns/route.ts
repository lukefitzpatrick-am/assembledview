import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { isFeatureOn } from "@/lib/features/server"
import { runPreviousCampaigns } from "@/lib/m365/links/previousCampaigns.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300
export const preferredRegion = ["syd1"]

/**
 * 19:30 UTC daily: 06:30 Melbourne in AEDT, 05:30 in AEST. The zz Previous
 * Campaigns rule (Q491: moves by itself; Q911: "zz - " rename 3 months after the
 * end, first) for the clients it is turned on for.
 * Does nothing while m365_previous_campaigns is off or before SQL 0167.
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  if (!(await isFeatureOn("m365_previous_campaigns"))) return NextResponse.json({ status: "off" })
  try {
    const out = await runPreviousCampaigns()
    if ("ok" in out) return NextResponse.json({ status: "not_ready", message: out.error })
    if (out.skipped.length) console.warn("[m365-previous-campaigns] skipped", JSON.stringify(out.skipped))
    return NextResponse.json({ status: "ok", renamed: out.renamed, moved: out.moved, skipped: out.skipped, left: out.left })
  } catch (err) {
    console.error("[m365-previous-campaigns]", err)
    return NextResponse.json({ status: "error", message: err instanceof Error ? err.message : "Failed" }, { status: 500 })
  }
}
