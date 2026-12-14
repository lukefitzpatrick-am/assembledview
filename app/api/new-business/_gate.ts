import { NextRequest, NextResponse } from "next/server"

import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { isStaffEmail } from "@/lib/m365/links/write"
import { requireAdmin } from "@/lib/requireRole"

/** NB1 routes: admins only, switch new_business. Returns the actor's email or a response to send. */
export async function newBusinessGate(request: NextRequest): Promise<{ actor: string } | { response: NextResponse }> {
  const gate = await requireAdmin(request)
  if ("response" in gate) return { response: gate.response }
  if (!(await isFeatureOn("new_business"))) return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) }
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return { response: NextResponse.json({ error: "Your login has no email." }, { status: 400 }) }
  return { actor }
}

/** Who goes into the prospect's channel: the owner (first, so they own a private channel), then whoever pressed the button. Staff only. */
export function channelPeople(owner: string, actor: string): string[] {
  return [...new Set([owner, actor])].filter(isStaffEmail)
}

export async function readId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const id = Number((await context.params).id)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}
