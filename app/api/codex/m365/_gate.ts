/**
 * Codex phase 2 Microsoft 365 route gates. Order as every Codex route:
 * codex_v2 (codexFlagGuard), then codex_m365 (404 when off), both here; then,
 * inline in each handler, the staff gate (requireCodexInternalAccess) and
 * the session email. The owner of anything Microsoft is always that email.
 */
import type { NextResponse } from "next/server"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError } from "../_shared"

/** 404 unless Codex and codex_m365 are on; null to go on. */
export async function m365SwitchGuard(): Promise<NextResponse | null> {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_m365"))) return jsonError(404, "not_found")
  return null
}

/** One cookie's value from the request, else null. */
export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=")
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return null
}

/** The redirect URI registered on the Entra app, on the host the person is using (so the sign-in cookie comes back with them). */
export function m365RedirectUri(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/api/codex/m365/callback`
}

/** Where the callback sends the person back to, with the outcome for the settings panel. */
export function tasksReturnPath(outcome: string): string {
  return `/tasks?m365=${encodeURIComponent(outcome)}`
}
