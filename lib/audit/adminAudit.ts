import { sql } from "drizzle-orm"
import type { NextRequest } from "next/server"

/**
 * Admin audit log (security review L4, migration 0136). Every admin write
 * route is wrapped: `export const POST = withAdminAudit(handler)`. After the
 * handler answers, one `admin_audit_log` row records who (session sub and
 * email), the method and path, the route's ids (`target`, from params) and
 * the response status. No request body. Rows start once marker
 * `0136_admin_audit_log` exists. A failed audit write is logged and never
 * blocks the change (Luke, Q79): money changes are recorded fail-closed in
 * `finance_edits` instead. The guard test `adminAudit.guard.test.ts` fails if
 * an admin write route is not wrapped.
 *
 * The database, marker and session modules (all server-only) load on first
 * use, so wrapping a route adds no import-time dependency (route tests mock
 * those modules, and vitest route tests need no server-only shim).
 */
export const ADMIN_AUDIT_MARKER = "0136_admin_audit_log"

export type AdminAuditRow = {
  actorSub: string
  actorEmail: string | null
  method: string
  path: string
  target: Record<string, string> | null
  status: number
}

type Actor = { sub: string; email: string | null }

type Deps = {
  markerApplied: () => Promise<boolean>
  actorOf: (request: Request) => Promise<Actor | null>
  insert: (row: AdminAuditRow) => Promise<void>
}

const AUDITED_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

function clip(value: string | null | undefined, max: number): string | null {
  if (value == null) return null
  const trimmed = String(value).trim()
  return trimmed ? trimmed.slice(0, max) : null
}

const defaultDeps: Deps = {
  markerApplied: async () => (await import("@/lib/db/markers")).isMarkerApplied(ADMIN_AUDIT_MARKER),
  actorOf: async (request) => {
    const { auth0 } = await import("@/lib/auth0")
    const session = await auth0.getSession(request as NextRequest)
    const sub = clip(session?.user?.sub, 200)
    if (!sub) return null
    return { sub, email: clip(session?.user?.email as string | undefined, 320) }
  },
  insert: async (row) => {
    const { getDb } = await import("@/db")
    await getDb().execute(sql`
      INSERT INTO public.admin_audit_log (actor_sub, actor_email, method, path, target, status)
      VALUES (
        ${row.actorSub},
        ${row.actorEmail},
        ${row.method},
        ${row.path},
        ${row.target ? JSON.stringify(row.target) : null}::jsonb,
        ${row.status}
      )
    `)
  },
}

let deps: Deps = defaultDeps

/** Tests only: replace the marker check, session read and insert (null restores them). */
export function setAdminAuditDepsForTests(next: Partial<Deps> | null): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps
}

async function targetOf(context: unknown): Promise<Record<string, string> | null> {
  try {
    const params = await (context as { params?: unknown } | undefined)?.params
    if (!params || typeof params !== "object") return null
    const out: Record<string, string> = {}
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      const text = clip(Array.isArray(value) ? value.join("/") : String(value ?? ""), 200)
      if (text) out[key.slice(0, 60)] = text
    }
    return Object.keys(out).length > 0 ? out : null
  } catch {
    return null
  }
}

/** Records one admin write. Never throws. */
export async function recordAdminWrite(request: Request, context: unknown, status: number): Promise<boolean> {
  try {
    const method = request.method.toUpperCase()
    if (!AUDITED_METHODS.has(method)) return false
    if (!(await deps.markerApplied())) return false
    const actor = await deps.actorOf(request)
    if (!actor) return false
    await deps.insert({
      actorSub: actor.sub,
      actorEmail: actor.email,
      method,
      path: clip(new URL(request.url).pathname, 500) ?? "/",
      target: await targetOf(context),
      status,
    })
    return true
  } catch (err) {
    console.error("[admin-audit] write failed", {
      method: request.method,
      path: (() => {
        try {
          return new URL(request.url).pathname
        } catch {
          return null
        }
      })(),
      message: err instanceof Error ? err.message : String(err),
    })
    return false
  }
}

/** Wraps an admin write route handler so every call is recorded (see file header). */
export function withAdminAudit<Req extends Request, Ctx extends unknown[], Res extends Response>(
  handler: (request: Req, ...rest: Ctx) => Promise<Res>,
): (request: Req, ...rest: Ctx) => Promise<Res> {
  return async (request: Req, ...rest: Ctx): Promise<Res> => {
    let response: Res
    try {
      response = await handler(request, ...rest)
    } catch (err) {
      await recordAdminWrite(request, rest[0], 500)
      throw err
    }
    await recordAdminWrite(request, rest[0], response.status)
    return response
  }
}
