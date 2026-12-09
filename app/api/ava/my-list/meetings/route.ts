/**
 * GET /api/ava/my-list/meetings: the signed-in person's own calendar from
 * today to 5 working days ahead, for the home screen's Meetings lane
 * (`readMyCalendar`). Their own delegated token (Calendars.Read), read on
 * their visit only; nothing is stored and nothing goes to AVA. Same gate as
 * My list.
 *
 * 200 { meetings } | 200 { meetings: [], needs: "calendar" } when the person
 * has not allowed calendar reading (or must connect again) | 404 off.
 */
import { NextRequest, NextResponse } from "next/server"

import { myListOwner } from "@/lib/ava/inbox/routeGate"
import { readMyCalendar } from "@/lib/ava/inbox/scan"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return staff.response
  const gate = await myListOwner(staff)
  if ("response" in gate) return gate.response
  try {
    return NextResponse.json(await readMyCalendar(request, gate.me), { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] my meetings failed", error instanceof Error ? error.message.slice(0, 40) : "error")
    return NextResponse.json({ error: "Your calendar could not be read just now." }, { status: 502, headers: { "Cache-Control": "no-store" } })
  }
}
