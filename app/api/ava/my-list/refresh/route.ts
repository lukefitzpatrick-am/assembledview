/**
 * POST /api/ava/my-list/refresh (Q103, switch ava_inbox_scan): reads the
 * person's own new mail, Teams and calendar with their own Microsoft sign-in
 * and stores suggestions. Runs on their visit only; never twice in 2 minutes.
 */
import { NextRequest, NextResponse } from "next/server"

import { lastScan } from "@/lib/ava/inbox/repo"
import { myListGate } from "@/lib/ava/inbox/routeGate"
import { runInboxScan } from "@/lib/ava/inbox/scan"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

const MIN_GAP_MS = 2 * 60_000

export async function POST(request: NextRequest) {
  const gate = await myListGate(request)
  if ("response" in gate) return gate.response
  try {
    const last = await lastScan(gate.me)
    if (last && Date.now() - Date.parse(last.scannedAt) < MIN_GAP_MS) return NextResponse.json({ added: 0, needs: [], failed: [], skipped: true })
    return NextResponse.json(await runInboxScan(request, gate.me))
  } catch (error) {
    console.error("[AVA] my list refresh failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "Your mail and Teams could not be read just now." }, { status: 500 })
  }
}
