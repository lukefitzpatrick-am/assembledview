/**
 * A route's last catch (Q858-869): the plain words from `describeError`, a
 * reference, the cause in the server log without typed values, and a row on
 * Admin > Errors. The response is `{ error, code, ref, fieldErrors?, detail? }`;
 * `detail` (reference, time, error type, field) is for admins only (Q860).
 */
import "server-only"

import { after, NextResponse } from "next/server"

import { getUserRoles } from "@/lib/rbac"

import { describeError, loggableCause, newErrorRef, type ErrorContext } from "./apiError"

type SessionUser = { email?: unknown; [key: string]: unknown }

export type ApiErrorOptions = ErrorContext & {
  /** What the person was doing, for the log and the Errors list: "Save client". */
  action: string
  /** The signed-in person (from the route's gate), for the Errors list and the admin detail. */
  user?: SessionUser | null
}

function pagePath(request: Request): string | null {
  const referer = request.headers.get("referer")
  if (!referer) return null
  try {
    return new URL(referer).pathname
  } catch {
    return null
  }
}

export type ApiErrorBody = {
  error: string
  message: string
  code: string
  ref: string
  fieldErrors?: Record<string, string>
  detail?: string
}

/** Logs, stores and describes the failure; `apiErrorResponse` sends it. For a route with its own body shape. */
export async function apiErrorBody(
  request: Request,
  error: unknown,
  options: ApiErrorOptions,
): Promise<{ status: number; body: ApiErrorBody }> {
  const described = describeError(error, options)
  const ref = newErrorRef()
  const route = new URL(request.url).pathname
  const cause = loggableCause(error)
  // Q863: the cause without the values people typed; never the query, params or row.
  console.error(`[api-error] ref=${ref} ${request.method} ${route} action="${options.action}" code=${described.code}${described.sqlstate ? ` sqlstate=${described.sqlstate}` : ""}${described.field ? ` field=${described.field}` : ""} cause=${cause}`)

  // A route that passes no user: read the session here, so the Errors list still says who.
  const user =
    options.user !== undefined
      ? options.user
      : await import("@/lib/auth0")
          .then(({ auth0 }) => auth0.getSession(request as Parameters<typeof auth0.getSession>[0]))
          .then((session) => (session?.user as SessionUser | undefined) ?? null)
          .catch(() => null)
  const email = typeof user?.email === "string" ? user.email : null
  const store = async () => {
    // Loaded here so a route's module graph (and its tests' database mocks) is unchanged until something fails.
    const events = await import("@/lib/errors/errorEvents.server").catch(() => null)
    await events?.recordErrorEvent({
      ref,
      userEmail: email,
      method: request.method,
      route,
      page: pagePath(request),
      action: options.action,
      status: described.status,
      code: described.code,
      field: described.field ?? null,
      message: described.message,
      cause,
    })
  }
  // After the response, so a database that is down doesn't hold the plain message back; inline outside a request (tests).
  try {
    after(store)
  } catch {
    await store()
  }

  const isAdmin = user ? getUserRoles(user as Parameters<typeof getUserRoles>[0]).includes("admin") : false
  const detail = isAdmin
    ? `Ref ${ref} · ${new Date().toISOString()} · ${request.method} ${route} · ${described.code}${described.sqlstate ? ` (${described.sqlstate})` : ""}${described.field ? ` · field ${described.field}` : ""}`
    : undefined

  return {
    status: described.status,
    body: {
      error: described.message,
      // The same words with the Ref, for screens that read `message` (Codex and older ones).
      message: `${described.message} Ref ${ref}`,
      code: described.code,
      ref,
      ...(described.fieldErrors ? { fieldErrors: described.fieldErrors } : {}),
      ...(detail ? { detail } : {}),
    },
  }
}

export async function apiErrorResponse(request: Request, error: unknown, options: ApiErrorOptions): Promise<NextResponse> {
  const { status, body } = await apiErrorBody(request, error, options)
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
}
