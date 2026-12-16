/**
 * GET and DELETE /api/ava/chats/<conversationId> (Q794-798): one of the
 * signed-in person's own saved chats. A tainted chat comes back with a fresh
 * signed taint marker, so it reopens read-only (Q797).
 */
import { NextRequest, NextResponse } from "next/server"

import { chatOwner } from "@/lib/ava/chats/owner"
import { deleteSavedChat, readSavedChat } from "@/lib/ava/chats/store.server"
import { normaliseConversationId } from "@/lib/ava/conversationScope"
import { signTaintMarker } from "@/lib/ava/taintMarker"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ conversationId: string }> }

async function gate(request: NextRequest, params: Params["params"]) {
  const staff = await requireRole(request, "admin")
  if ("response" in staff) return { response: staff.response }
  const owner = chatOwner(staff.session?.user as { sub?: unknown; email?: unknown } | undefined)
  const conversationId = normaliseConversationId((await params).conversationId)
  if (!owner) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  if (!conversationId) return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) }
  return { owner, conversationId }
}

export async function GET(request: NextRequest, { params }: Params) {
  const g = await gate(request, params)
  if ("response" in g) return g.response
  try {
    const chat = await readSavedChat(g.owner, g.conversationId)
    if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const taintMarker = chat.tainted ? signTaintMarker({ sub: g.owner, conversationId: g.conversationId }) : null
    return NextResponse.json({ chat, ...(taintMarker ? { taintMarker } : {}) }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] saved chat read failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "This chat could not be loaded." }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const g = await gate(request, params)
  if ("response" in g) return g.response
  try {
    const gone = await deleteSavedChat(g.owner, g.conversationId)
    return gone ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 })
  } catch (error) {
    console.error("[AVA] saved chat delete failed", error instanceof Error ? error.name : "error")
    return NextResponse.json({ error: "This chat could not be deleted." }, { status: 500 })
  }
}
