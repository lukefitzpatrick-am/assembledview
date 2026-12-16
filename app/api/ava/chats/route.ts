/**
 * GET /api/ava/chats (Q794-798): the signed-in person's saved Ava chats,
 * newest first. Their own chats only; no admin view of anyone else's. Empty
 * until SQL 0186 has run.
 */
import { NextRequest, NextResponse } from "next/server"

import { chatOwner } from "@/lib/ava/chats/owner"
import { listSavedChats } from "@/lib/ava/chats/store.server"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return staff.response
  const owner = chatOwner(staff.session?.user as { sub?: unknown; email?: unknown } | undefined)
  if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    return NextResponse.json({ chats: await listSavedChats(owner) }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] saved chats list failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "Your chats could not be loaded." }, { status: 500 })
  }
}
