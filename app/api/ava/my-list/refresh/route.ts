/**
 * POST /api/ava/my-list/refresh (Q103, switch ava_inbox_scan): reads the
 * person's own new mail, Teams and calendar with their own Microsoft sign-in
 * and stores suggestions. Runs on their visit only; never twice in 2 minutes.
 */
import { NextRequest, NextResponse } from "next/server"

import { parsePgTime } from "@/lib/ava/inbox/myList"
import { lastScan } from "@/lib/ava/inbox/repo"
import { myListOwner } from "@/lib/ava/inbox/routeGate"
import { requireRole } from "@/lib/requireRole"
import { runInboxScan } from "@/lib/ava/inbox/scan"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

const MIN_GAP_MS = 2 * 60_000

async function handlePOST(request: NextRequest) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return staff.response
  const gate = await myListOwner(staff)
  if ("response" in gate) return gate.response
  try {
    const last = await lastScan(gate.me)
    if (last && Date.now() - parsePgTime(last.scannedAt).getTime() < MIN_GAP_MS) return NextResponse.json({ added: 0, needs: [], failed: [], skipped: true })
    return NextResponse.json(await runInboxScan(request, gate.me))
  } catch (error) {
    console.error("[AVA] my list refresh failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "Your mail and Teams could not be read just now." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
