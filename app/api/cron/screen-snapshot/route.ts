import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { melbourneParts } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { DAILY_PASS_FIRST_HOUR } from "@/lib/screen/results"
import { buildAndStoreSnapshot } from "@/lib/screen/store.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300
export const preferredRegion = ["syd1"]

/** Melbourne hours the screen is on the wall (06:00 to 19:59). */
const SCREEN_FIRST_HOUR = 6
const SCREEN_LAST_HOUR = 19

/**
 * Wall screen snapshot (wall screen D1): every 15 minutes, acts only from
 * 06:00 to 19:59 Melbourne. Builds one aggregate of live and upcoming
 * campaigns, clients, publishers, pacing counts and (about hourly) industry
 * headlines, with no dollar amounts,
 * stores it in screen_snapshots and deletes rows older than two days.
 * Needs the wall_screen switch (Admin > Features), which needs migration 0155.
 * From 10am it also works out the day's ROAS lifts and ads in market once.
 * `?force=1` builds outside those hours, reads the news again and runs that
 * daily pass at once (still needs the cron secret).
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  if (!(await isFeatureOn("wall_screen"))) return NextResponse.json({ skipped: "disabled" })
  const force = new URL(request.url).searchParams.get("force") === "1"
  const hour = melbourneParts(new Date()).hour
  if (!force && (hour < SCREEN_FIRST_HOUR || hour > SCREEN_LAST_HOUR)) {
    return NextResponse.json({ skipped: "outside_screen_hours" })
  }
  try {
    const dailyPass = force || hour >= DAILY_PASS_FIRST_HOUR
    return NextResponse.json({ status: "ok", ...(await buildAndStoreSnapshot(undefined, undefined, { dailyPass, refreshNews: force })) })
  } catch (err) {
    console.error("[screen-snapshot]", err)
    return NextResponse.json({ status: "error", message: err instanceof Error ? err.message : "build failed" }, { status: 500 })
  }
}
