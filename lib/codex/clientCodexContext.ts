/**
 * Codex phase 4 team memory for AVA (switch codex_ava_memory): for one
 * client and its MBAs, the decisions in force, the notes (titles, and one
 * note's current text on request) and the open tasks the person may see.
 * A Codex read module (C-200, `CODEX_READ_MODULES`): selects only.
 *
 * - Off (codex_ava_memory reads off, which needs codex_notes and 0129):
 *   null, nothing read.
 * - Decisions in force: not superseded by a later one. Thread messages are
 *   left out (chat, not record).
 * - Tasks: not done, not deleted, the Tasks list visibility rule
 *   (`taskVisibilityCondition`, C-211). A title from an internal meeting
 *   (F9, same predicate as `myOpenTasks.ts`) is withheld.
 * - Everything here is people's free text (a note can hold pasted client
 *   email), so the AVA tool that returns it taints the conversation (P4-D3).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { taskVisibilityCondition } from "@/lib/codex/taskVisibility"
import { isFeatureOn } from "@/lib/features/server"

type Executor = { execute: (q: ReturnType<typeof sql>) => Promise<unknown> }

const MAX_DECISIONS = 30
const MAX_NOTES = 30
const MAX_TASKS = 40
export const CODEX_NOTE_TEXT_MAX = 8000

export type ClientCodexContext = {
  client_id: number
  mbas: string[]
  decisions: Array<{ id: number; where: string; question: string; choice: string; rationale: string | null; decided_on: string; decided_by: string }>
  notes: Array<{ id: number; where: string; title: string; updated_at: string; version: number }>
  note?: { id: number; title: string; version: number; text: string; truncated: boolean } | null
  open_tasks: Array<{ id: number; title: string; status: string; mba_number: string | null; due_on: string | null; assignee: string | null }>
}

const str = (v: unknown) => (v == null ? "" : String(v))
const whereOf = (kind: unknown, ref: unknown) => (kind === "mba" ? str(ref).toUpperCase() : "client")

/** Null when the switch is off. `noteId` adds that note's current text when it belongs to this client or its MBAs. */
export async function readClientCodexContext(
  clientId: number,
  viewerEmail: string,
  noteId: number | null = null,
  database: Executor = getDb() as unknown as Executor,
): Promise<ClientCodexContext | null> {
  if (!Number.isSafeInteger(clientId) || clientId <= 0) throw new RangeError("clientId must be a positive integer")
  if (!(await isFeatureOn("codex_ava_memory"))) return null
  const mbas = executeRows(
    await database.execute(sql`SELECT lower(mba_number) AS mba FROM public.media_plan_masters WHERE client_id = ${clientId} ORDER BY mba_number`),
  ).map((r) => str(r.mba))
  const mbaList = sql`(SELECT jsonb_array_elements_text(${JSON.stringify(mbas)}::jsonb))`
  const refs = sql`((s.scope_kind = 'client' AND s.scope_ref = ${String(clientId)}) OR (s.scope_kind = 'mba' AND s.scope_ref IN ${mbaList}))`

  const decisions = executeRows(
    await database.execute(sql`
      SELECT s.id, s.scope_kind, s.scope_ref, s.question, s.choice, s.rationale, s.decided_on::text AS decided_on, s.decided_by_email
        FROM public.codex_decisions s
       WHERE ${refs} AND NOT EXISTS (SELECT 1 FROM public.codex_decisions n WHERE n.supersedes_id = s.id)
       ORDER BY s.decided_on DESC, s.id DESC
       LIMIT ${MAX_DECISIONS}`),
  ).map((r) => ({
    id: Number(r.id),
    where: whereOf(r.scope_kind, r.scope_ref),
    question: str(r.question),
    choice: str(r.choice),
    rationale: r.rationale == null ? null : str(r.rationale),
    decided_on: str(r.decided_on),
    decided_by: str(r.decided_by_email),
  }))

  const notes = executeRows(
    await database.execute(sql`
      SELECT s.id, s.scope_kind, s.scope_ref, s.title, s.updated_at, s.current_version
        FROM public.codex_notes s
       WHERE ${refs} AND s.deleted_at IS NULL
       ORDER BY s.updated_at DESC, s.id DESC
       LIMIT ${MAX_NOTES}`),
  ).map((r) => ({
    id: Number(r.id),
    where: whereOf(r.scope_kind, r.scope_ref),
    title: str(r.title),
    updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : str(r.updated_at),
    version: Number(r.current_version),
  }))

  let note: ClientCodexContext["note"]
  if (noteId != null) {
    const row = executeRows(
      await database.execute(sql`
        SELECT s.id, v.title, v.version, v.body
          FROM public.codex_notes s
          JOIN public.codex_note_versions v ON v.note_id = s.id AND v.version = s.current_version
         WHERE s.id = ${noteId} AND s.deleted_at IS NULL AND ${refs}`),
    )[0]
    const body = row ? str(row.body) : ""
    note = row
      ? { id: Number(row.id), title: str(row.title), version: Number(row.version), text: body.slice(0, CODEX_NOTE_TEXT_MAX), truncated: body.length > CODEX_NOTE_TEXT_MAX }
      : null
  }

  const visible = await taskVisibilityCondition(database as unknown as Parameters<typeof taskVisibilityCondition>[0], viewerEmail.trim().toLowerCase(), sql`t.project_id`)
  const open_tasks = executeRows(
    await database.execute(sql`
      SELECT t.id, t.status, t.mba_number, t.assignee_name, t.assignee_email,
        (t.due_date AT TIME ZONE 'Australia/Melbourne')::date::text AS due_on,
        CASE WHEN t.source_note_id IS NULL OR EXISTS (
          SELECT 1 FROM public.client_notes n
           WHERE n.id = t.source_note_id AND n.is_internal IS NOT TRUE AND coalesce(n.attributed_type, '') <> 'internal'
        ) THEN t.title ELSE NULL END AS title
        FROM public.tasks t
       WHERE t.deleted_at IS NULL AND t.status <> 'done'
         AND (t.client_id = ${clientId} OR lower(t.mba_number) IN ${mbaList})
         AND ${visible ? sql`${visible}` : sql`true`}
       ORDER BY t.due_date NULLS LAST, t.id
       LIMIT ${MAX_TASKS}`),
  ).map((r) => ({
    id: Number(r.id),
    title: r.title == null ? "(title withheld: from an internal meeting)" : str(r.title),
    status: str(r.status),
    mba_number: r.mba_number == null ? null : str(r.mba_number),
    due_on: r.due_on == null ? null : str(r.due_on),
    assignee: r.assignee_name == null && r.assignee_email == null ? null : str(r.assignee_name ?? r.assignee_email),
  }))

  return { client_id: clientId, mbas, decisions, notes, ...(noteId != null ? { note } : {}), open_tasks }
}
