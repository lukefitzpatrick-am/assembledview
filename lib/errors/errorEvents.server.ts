/**
 * The Errors list (0189, Q864): what staff hit, by reference. Written by
 * `apiErrorResponse`, read by Admin > Errors. Nothing is read or written
 * until marker 0189_app_error_events exists. Rows older than 30 days are
 * deleted on a write. Holds the plain message people saw and the cause
 * without typed values (Q863).
 */
import "server-only"

import { desc, gte, lt, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"

const t = schema.appErrorEvents
export const APP_ERROR_EVENTS_MARKER = "0189_app_error_events"
export const ERROR_EVENTS_KEEP_DAYS = 30

export type ErrorEventInput = {
  ref: string
  userEmail: string | null
  method: string
  route: string
  page: string | null
  action: string
  status: number
  code: string
  field: string | null
  message: string
  cause: string | null
}

export type ErrorEventRow = ErrorEventInput & { occurredAt: string }

/** Never throws: a failed write is logged under the same reference and the refusal still goes out. */
export async function recordErrorEvent(input: ErrorEventInput): Promise<void> {
  try {
    if (!(await isMarkerApplied(APP_ERROR_EVENTS_MARKER))) return
    const db = getDb()
    await db.insert(t).values({
      ...input,
      route: input.route.slice(0, 300),
      page: input.page?.slice(0, 300) ?? null,
      action: input.action.slice(0, 200),
      message: input.message.slice(0, 1000),
      cause: input.cause?.slice(0, 2000) ?? null,
    })
    await db.delete(t).where(lt(t.occurredAt, sql`now() - make_interval(days => ${ERROR_EVENTS_KEEP_DAYS})`))
  } catch (error) {
    console.warn(`[api-error] ref=${input.ref} not stored on the Errors list`, error instanceof Error ? error.name : "")
  }
}

/** Null until 0189 is run (the page says so); otherwise newest first. */
export async function listErrorEvents(days: number): Promise<ErrorEventRow[] | null> {
  if (!(await isMarkerApplied(APP_ERROR_EVENTS_MARKER))) return null
  const rows = await getDb()
    .select({
      ref: t.ref,
      occurredAt: sql<string>`to_json(${t.occurredAt}) #>> '{}'`,
      userEmail: t.userEmail,
      method: t.method,
      route: t.route,
      page: t.page,
      action: t.action,
      status: t.status,
      code: t.code,
      field: t.field,
      message: t.message,
      cause: t.cause,
    })
    .from(t)
    .where(gte(t.occurredAt, sql`now() - make_interval(days => ${days})`))
    .orderBy(desc(t.occurredAt))
    .limit(500)
  return rows
}
