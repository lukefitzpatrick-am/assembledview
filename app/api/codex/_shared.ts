import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { auth0 } from "@/lib/auth0"
import { LOCK_CONFLICT_MESSAGE } from "@/lib/codex/dbErrors"
import { isLockConflict } from "@/lib/db/pgError"
import { apiErrorBody } from "@/lib/http/apiErrorResponse.server"
import { failureText } from "@/lib/http/readApiError"
import {
  CODEX_SHADOW_ROLES,
  userHasCodexShadowAccess,
} from "@/lib/codex/shadowRoles"
import { getUserRoles, type UserRole } from "@/lib/rbac"

/** Re-export for API consumers — source of truth is `lib/codex/shadowRoles.ts`. */
export { CODEX_SHADOW_ROLES }

export type CodexAuthOk = {
  session: NonNullable<Awaited<ReturnType<typeof auth0.getSession>>>
  roles: UserRole[]
}

export type CodexAuthResult = CodexAuthOk | { error: NextResponse }

/** 404 when Codex v2 flag is off — checked before auth (module invisible). */
export async function codexFlagGuard(): Promise<NextResponse | null> {
  return null
}

/**
 * Auth gate for Codex routes: require session; allow CODEX_SHADOW_ROLES only.
 * Client roles get 403.
 */
export async function requireCodexInternalAccess(
  request: Request
): Promise<CodexAuthResult> {
  const session = await auth0.getSession(request as NextRequest)
  if (!session?.user) {
    return {
      error: NextResponse.json({ error: "unauthorised" }, { status: 401 }),
    }
  }

  const roles = getUserRoles(session.user)
  if (!userHasCodexShadowAccess(roles)) {
    return {
      error: NextResponse.json({ error: "forbidden" }, { status: 403 }),
    }
  }

  return { session, roles }
}

export function sessionEmail(
  session: CodexAuthOk["session"],
  fallback?: string | null
): string | null {
  const fromSession =
    typeof session.user?.email === "string" ? session.user.email.trim() : ""
  const email = fromSession || fallback?.trim() || ""
  return email ? email.toLowerCase() : null
}

export function jsonError(
  status: number,
  error: string,
  message?: string
): NextResponse {
  return NextResponse.json(
    message ? { error, message } : { error },
    { status }
  )
}

/**
 * R1 (B43fix): a deadlock (40P01) or a lock that could not be taken (55P03)
 * is 409 `try_again`: the transaction rolled back whole, so a retry is safe.
 * Null for any other error.
 */
export function lockConflictResponse(error: unknown): NextResponse | null {
  if (!isLockConflict(error)) return null
  console.warn("[codex] write stopped by a lock conflict; answered 409 try_again", error)
  return jsonError(409, "try_again", LOCK_CONFLICT_MESSAGE)
}

/**
 * R1 (B43fix): a Codex write route's last catch. A lock conflict is 409
 * `try_again`; anything else is answered `{ error: title, message, code, ref }`
 * where `message` is the plain words with the reference (Q858-869), never a
 * database error's own text. The cause is logged without typed values and
 * listed on Admin > Errors.
 */
/** "Couldn't update task" is the action "Update task" on the Errors list; otherwise the log label. */
function codexAction(label: string, title: string): string {
  const rest = /^Couldn't (.+)$/.exec(title)?.[1]
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : label.replace(/:$/, "")
}

export async function writeFailureResponse(request: Request, error: unknown, label: string, title: string): Promise<NextResponse> {
  const busy = lockConflictResponse(error)
  if (busy) return busy
  const session = await auth0.getSession(request as NextRequest).catch(() => null)
  const { status, body } = await apiErrorBody(request, error, { action: codexAction(label, title), user: session?.user ?? null, appErrorText: true })
  return NextResponse.json({ ...body, error: title, message: failureText({ message: body.error, ref: body.ref }) }, { status })
}

/**
 * B42 (C-211): a task in a private project the viewer cannot see is
 * answered as missing (404 `not_found`, existence not confirmed) on every
 * single-task route. Call right after the staff gate. An id that is not a
 * positive whole number passes through (the route answers its own 400).
 * Before 0118 nothing is read (no private project can exist).
 */
export async function hiddenTaskGuard(
  context: { params: Promise<{ id: string }> },
  session: CodexAuthOk["session"]
): Promise<NextResponse | null> {
  const id = Number((await context.params).id)
  if (!Number.isSafeInteger(id) || id < 1) return null
  try {
    const { isTaskHiddenFrom } = await import("@/lib/codex/taskVisibility")
    const { db } = await import("@/db")
    if (await isTaskHiddenFrom(db, id, sessionEmail(session))) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    return null
  } catch (error) {
    console.error("[codex] task visibility check failed", error)
    return NextResponse.json({ error: "task_visibility_failed" }, { status: 500 })
  }
}

/** B42 (C-211): the first of `ids` in a private project the viewer cannot see, or null. */
export async function firstHiddenTaskId(
  ids: readonly number[],
  session: CodexAuthOk["session"]
): Promise<number | null> {
  const { hiddenTaskIds } = await import("@/lib/codex/taskVisibility")
  const { db } = await import("@/db")
  const hidden = await hiddenTaskIds(db, ids, sessionEmail(session))
  return ids.find((id) => hidden.has(id)) ?? null
}
