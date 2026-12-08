/**
 * GET /api/ava/my-list (Q88/Q107, switch ava_inbox_scan): the signed-in
 * person's one list. Their own rows only; read only.
 */
import { NextRequest, NextResponse } from "next/server"

import { readMyList } from "@/lib/ava/inbox/myListRead"
import { listFollowedMbas } from "@/lib/campaignFollows/store.server"
import { myListOwner } from "@/lib/ava/inbox/routeGate"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return staff.response
  const gate = await myListOwner(staff)
  if ("response" in gate) return gate.response
  try {
    const followed = await listFollowedMbas(gate.me)
    return NextResponse.json(await readMyList(gate.me, { followedMbas: followed ? new Set(followed.map((m) => m.toLowerCase())) : undefined }), { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] my list failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "My list could not be loaded." }, { status: 500 })
  }
}
