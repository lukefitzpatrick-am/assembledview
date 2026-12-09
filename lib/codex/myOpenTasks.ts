/**
 * A person's open tasks due soon, for read-only helpers outside Tasks (AVA's
 * "My priorities"). A Codex read module (C-200, `CODEX_READ_MODULES`): one
 * select, no writes.
 *
 * - Only with `codex_v2` on; off answers null and reads nothing.
 * - Open: not done and not deleted. Assigned to the viewer, compared as
 *   roster primaries when `codex_roster_aliases` is on (F4).
 * - `listMyOpenTasksDue`: due on or before `dueBefore` (a Sydney date,
 *   YYYY-MM-DD), so overdue tasks are included; no due date is left out.
 *   `listMyOpenTasks`: every open task, any due date or none (the home
 *   screen's Tasks lane).
 * - The same visibility rule as the Tasks list (`taskVisibilityCondition`):
 *   a task in a private project the viewer can't see is never returned.
 * - `title_safe`: false when the task was made from a meeting note that is
 *   internal (the F9 rule, the same predicate as the `ava_read` policy on
 *   `client_notes`) or whose note is missing (fail closed). A caller that
 *   sends text to AVA shows only safe titles.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { canonicalEmailSql, loadAccessIdentity, taskVisibilityCondition } from "@/lib/codex/taskVisibility"
import { isFeatureOn } from "@/lib/features/server"

type MyOpenTask = {
  id: number
  status: string
  /** Sydney date, YYYY-MM-DD; null when the task has no due date. */
  due_on: string | null
  mba_number: string | null
  title: string
  /** True when the task was made from a meeting note. */
  from_meeting: boolean
  /** False when the title may carry internal meeting text (F9). */
  title_safe: boolean
}
type MyOpenTaskDue = MyOpenTask & { due_on: string }

/** At most this many, soonest due first. */
const MY_OPEN_TASKS_DUE_MAX = 50

const YMD = /^\d{4}-\d{2}-\d{2}$/

type Executor = { execute: (q: ReturnType<typeof sql>) => Promise<unknown> }

/** Null when Codex is off. Throws on a bad `dueBefore`. */
export async function listMyOpenTasksDue(
  viewerEmail: string,
  dueBefore: string,
  database: Executor = getDb() as unknown as Executor,
): Promise<MyOpenTaskDue[] | null> {
  if (!YMD.test(dueBefore)) throw new RangeError("dueBefore must be YYYY-MM-DD")
  return (await readOpenTasks(viewerEmail, dueBefore, database)) as MyOpenTaskDue[] | null
}

/** Every open task assigned to the viewer, dated first (soonest), then undated. Null when Codex is off. */
export async function listMyOpenTasks(viewerEmail: string, database: Executor = getDb() as unknown as Executor): Promise<MyOpenTask[] | null> {
  return readOpenTasks(viewerEmail, null, database)
}

async function readOpenTasks(viewerEmail: string, dueBefore: string | null, database: Executor): Promise<MyOpenTask[] | null> {
  const me = viewerEmail.trim().toLowerCase()
  if (!me) return []
  if (!(await isFeatureOn("codex_v2"))) return null
  const db = database as unknown as Parameters<typeof loadAccessIdentity>[0]
  const identity = await loadAccessIdentity(db)
  const visible = await taskVisibilityCondition(db, me, sql`t.project_id`, identity)
  const dueOn = sql`(t.due_date AT TIME ZONE 'Australia/Sydney')::date`
  const rows = executeRows(
    await database.execute(sql`
      SELECT t.id, t.status, ${dueOn}::text AS due_on, t.mba_number, t.title,
        (t.source_note_id IS NOT NULL) AS from_meeting,
        (t.source_note_id IS NULL OR EXISTS (
          SELECT 1 FROM public.client_notes n
          WHERE n.id = t.source_note_id
            AND n.is_internal IS NOT TRUE
            AND coalesce(n.attributed_type, '') <> 'internal'
        )) AS title_safe
      FROM public.tasks t
      WHERE t.deleted_at IS NULL
        AND t.status <> 'done'
        AND ${dueBefore === null ? sql`true` : sql`t.due_date IS NOT NULL AND ${dueOn} <= ${dueBefore}::date`}
        AND ${canonicalEmailSql(sql`t.assignee_email`, identity)} = ${canonicalEmailSql(sql`${me}::text`, identity)}
        AND ${visible ? sql`${visible}` : sql`true`}
      ORDER BY ${dueOn} NULLS LAST, t.id
      LIMIT ${MY_OPEN_TASKS_DUE_MAX}`),
  )
  return rows.map((r) => ({
    id: Number(r.id),
    status: String(r.status),
    due_on: r.due_on == null ? null : String(r.due_on),
    mba_number: r.mba_number == null || String(r.mba_number).trim() === "" ? null : String(r.mba_number),
    title: String(r.title ?? ""),
    from_meeting: r.from_meeting === true,
    title_safe: r.title_safe === true,
  }))
}
