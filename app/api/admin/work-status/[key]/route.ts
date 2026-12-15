import { NextResponse, type NextRequest } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { requireAdmin } from "@/lib/requireRole"
import { editItem, workStatusReady, type ItemEdit } from "@/lib/workStatus/store.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function textOrNull(value: unknown, max: number): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== "string") throw new Error("expected text")
  const s = value.replace(/\s+/g, " ").trim()
  if (s.length > max) throw new Error(`at most ${max} characters`)
  return s || null
}

/**
 * PATCH { hidden?, title?, next_step? }: an admin hides or rewords one item
 * (Q600). Kept until the item's step changes. null or "" clears a rewording.
 */
async function handlePATCH(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await workStatusReady())) return NextResponse.json({ error: "not_ready" }, { status: 409 })
  const { key } = await context.params
  let body: Record<string, unknown>
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>
  } catch {
    body = {}
  }
  const edit: ItemEdit = {}
  try {
    if (body.hidden !== undefined) {
      if (typeof body.hidden !== "boolean") throw new Error("hidden is true or false")
      edit.hidden = body.hidden
    }
    const title = textOrNull(body.title, 140)
    if (title !== undefined) edit.titleOverride = title
    const next = textOrNull(body.next_step, 300)
    if (next !== undefined) edit.nextStepOverride = next
  } catch (error) {
    return NextResponse.json({ error: "bad_request", message: (error as Error).message }, { status: 400 })
  }
  if (!Object.keys(edit).length) return NextResponse.json({ error: "bad_request", message: "Nothing to change." }, { status: 400 })
  const email = String(gate.session?.user?.email ?? "").trim().toLowerCase() || "admin"
  const item = await editItem(key, edit, email)
  if (!item) return NextResponse.json({ error: "not_found" }, { status: 404 })
  return NextResponse.json({ item })
}

export const PATCH = withAdminAudit(handlePATCH)
