/**
 * GET /api/ava/my-list (Q88/Q107, switch ava_inbox_scan): the signed-in
 * person's one list. Their own rows only; read only.
 */
import { NextRequest, NextResponse } from "next/server"

import { readMyList } from "@/lib/ava/inbox/myListRead"
import { myListGate } from "@/lib/ava/inbox/routeGate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const gate = await myListGate(request)
  if ("response" in gate) return gate.response
  try {
    return NextResponse.json(await readMyList(gate.me), { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] my list failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "My list could not be loaded." }, { status: 500 })
  }
}
