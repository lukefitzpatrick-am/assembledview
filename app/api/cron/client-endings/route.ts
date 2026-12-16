import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { endingRefsDue } from "@/lib/clientOnboarding/endingSoon.server"
import { notifyEndingSoon } from "@/lib/codex/endingSoonNotify"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 60
export const preferredRegion = ["syd1"]

/**
 * Daily, 21:00 UTC (7 or 8am Melbourne). Bell notices to admins for contract terms in their 90-day
 * alert window (Q746 to Q749). Writing twice in a day is harmless: one notice per admin per term.
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  try {
    const { refs } = await endingRefsDue(getMelbourneTodayISO())
    return NextResponse.json({ status: "ok", due: refs.length, ...(await notifyEndingSoon(refs)) })
  } catch (err) {
    console.error("[client-endings]", err)
    return NextResponse.json({ status: "error", message: err instanceof Error ? err.message : "run failed" }, { status: 500 })
  }
}
