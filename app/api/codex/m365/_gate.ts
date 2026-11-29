/**
 * Codex phase 2 Microsoft 365 route gate. Order as every Codex route:
 * codex_v2 (codexFlagGuard), then codex_m365 (404 when off), then the staff
 * gate (requireCodexInternalAccess), then the session email. The owner of
 * anything Microsoft is always this session email.
 */
import type { NextResponse } from "next/server"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess, sessionEmail } from "../_shared"

export async function m365Gate(request: Request): Promise<{ email: string } | { error: NextResponse }> {
  const flag = await codexFlagGuard()
  if (flag) return { error: flag }
  if (!(await isFeatureOn("codex_m365"))) return { error: jsonError(404, "not_found") }
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return { error: auth.error }
  const email = sessionEmail(auth.session)
  if (!email) return { error: jsonError(401, "unauthorised") }
  return { email }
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
