/**
 * Codex phase 3 route gates (notes, decisions, threads). Order as every
 * Codex route: codex_v2 (codexFlagGuard), then codex_notes (404 when off),
 * both here; then, inline in each handler, the staff gate
 * (requireCodexInternalAccess) and the session email. The author of every
 * write is that email, never a body field.
 */
import type { NextResponse } from "next/server"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import type { RosterPerson } from "@/lib/codex/rosterResolve"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError } from "../_shared"

/** 404 unless Codex and codex_notes are on; null to go on. */
export async function notesSwitchGuard(): Promise<NextResponse | null> {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_notes"))) return jsonError(404, "not_found")
  return null
}

/** What mention parsing and notifying need: the roster, the alias switch, the notifications switch. */
export async function mentionOptions(): Promise<{ roster: RosterPerson[]; aliases: boolean; notify: boolean }> {
  const [roster, aliases, notify] = await Promise.all([loadRosterPeople(), isFeatureOn("codex_roster_aliases"), isFeatureOn("codex_notifications")])
  return { roster, aliases, notify }
}

/** A positive integer id from a path segment, else null. */
export function parseId(raw: string): number | null {
  const n = Number(raw)
  return /^[1-9]\d{0,17}$/.test(raw) && Number.isSafeInteger(n) ? n : null
}

/** The request body as an object, else null. */
export async function readObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The status a store refusal answers with. */
export const NOTE_FAILURE_STATUS: Record<string, number> = { not_found: 404, scope_not_found: 404, locked: 409, stale: 409, forbidden: 403 }

/** The name the session gives, for a comment's author_name. */
export function sessionName(session: { user?: { name?: unknown } }): string | null {
  const name = typeof session.user?.name === "string" ? session.user.name.trim() : ""
  return name && name.length <= 200 && !name.includes("@") ? name : null
}

export { jsonError }
