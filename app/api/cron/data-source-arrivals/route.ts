import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { recordArrivals } from "@/lib/dataQuality/arrivalRecord.server"
import { isFeatureOn } from "@/lib/features/server"
import { logJob } from "@/lib/log"

export const dynamic = "force-dynamic"
export const maxDuration = 120
export const runtime = "nodejs"
export const preferredRegion = ["syd1"]

/**
 * Daily arrival record for Data quality > Sources (Q458) and the 10:00 email
 * when a source is missing or late (Q466; email files at 11:00). Auth:
 * CRON_SECRET. Cron every 30 minutes, 18:00 to 04:30 UTC, so both AEDT and
 * AEST cover the window; acts only from 05:00 to 14:59 Melbourne.
 * Switch `data_quality_queue` off: does nothing.
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  if (!(await isFeatureOn("data_quality_queue"))) return NextResponse.json({ skipped: "switch off" })
  try {
    const result = await recordArrivals()
    logJob(JSON.stringify({ event: "data_source_arrivals", ...result }))
    return NextResponse.json(result)
  } catch (err) {
    console.error("[cron/data-source-arrivals] failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
