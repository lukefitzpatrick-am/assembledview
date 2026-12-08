import { NextRequest, NextResponse } from "next/server"

import { recordPacingPageOpen } from "@/lib/pacing/pageOpens.server"
import { isPacingPage } from "@/lib/pacing/pacingPages"
import { requirePacingStaff } from "@/lib/pacing/staffGate"

export const dynamic = "force-dynamic"

/**
 * POST { page }: count one open of a Pacing page for the signed-in staff
 * member (Q161, 0141). Answers 204 whether or not the table exists yet; a
 * count never blocks the page.
 */
export async function POST(request: NextRequest) {
  const staff = await requirePacingStaff(request)
  if ("response" in staff) return staff.response
  const body = (await request.json().catch(() => null)) as { page?: unknown } | null
  if (!isPacingPage(body?.page)) return NextResponse.json({ error: "Unknown page" }, { status: 400 })
  try {
    await recordPacingPageOpen(staff.email, body.page)
  } catch (err) {
    console.error("[api/pacing/page-opens] failed", err)
  }
  return new NextResponse(null, { status: 204 })
}
