import { NextResponse } from "next/server"

import { secretsEqual } from "@/lib/auth/assertCronSecret"
import { notifyWorkLive } from "@/lib/codex/workLiveNotify"
import { signingKeyForSync } from "@/lib/security/signingSecretNode"
import { parseWorkStatusPayload } from "@/lib/workStatus/items"
import { saveRun, workStatusReady } from "@/lib/workStatus/store.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const preferredRegion = ["syd1"]

/** A full run is ~300 short items; anything far bigger is not the run. */
const MAX_BODY_BYTES = 512 * 1024

/**
 * Fixes and features (Q597, Q598): the twice-daily Claude run POSTs
 * `{ items: [...] }` here with `x-work-status-key`. The key is derived from
 * APP_SIGNING_SECRET (purpose "work-status"); admins see it on the page. This
 * door only writes work_status_items and work_status_runs, nothing else.
 */
export async function POST(request: Request) {
  const expected = signingKeyForSync("work-status")
  const given = request.headers.get("x-work-status-key")?.trim() ?? ""
  if (!expected || !given || !secretsEqual(given, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  if (!(await workStatusReady())) {
    return NextResponse.json({ error: "not_ready", message: "Run SQL 0171 first." }, { status: 409 })
  }
  const raw = await request.text()
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 })
  let items
  try {
    items = parseWorkStatusPayload(JSON.parse(raw))
  } catch (error) {
    return NextResponse.json({ error: "bad_request", message: (error as Error).message }, { status: 400 })
  }
  let result
  try {
    result = await saveRun(items)
  } catch (error) {
    console.error("[work-status] save failed", error)
    return NextResponse.json({ error: "save_failed" }, { status: 500 })
  }
  // Bell notices to whoever raised an item that went Live (Q607); never fails the save.
  const notified = await notifyWorkLive(result.wentLive)
  return NextResponse.json({ saved: result.saved, wentLive: result.wentLive.map((l) => l.key), notified })
}
