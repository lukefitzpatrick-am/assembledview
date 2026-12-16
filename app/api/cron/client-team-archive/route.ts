import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { runClientTeamArchive } from "@/lib/clients/teamArchive.server"
import { isMelbourneCronHour } from "@/lib/cron/melbourneCrons"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300
export const preferredRegion = ["syd1"]

/**
 * 07:00 Melbourne (20:00 UTC in AEDT, 21:00 in AEST; only the run in the Melbourne 07:00 hour
 * acts). Archives the Team of a client archived 60 days ago and unarchives it when the client is
 * restored (Q708). Needs the provisioning certificate and TeamSettings.ReadWrite.All.
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  if (!isMelbourneCronHour("/api/cron/client-team-archive", new Date())) {
    return NextResponse.json({ skipped: "not_melbourne_0700_hour" })
  }
  try {
    return NextResponse.json({ status: "ok", ...(await runClientTeamArchive(getMelbourneTodayISO())) })
  } catch (err) {
    console.error("[client-team-archive]", err)
    return NextResponse.json({ status: "error", message: err instanceof Error ? err.message : "run failed" }, { status: 500 })
  }
}
