/**
 * Codex triage read (roadmap phase 1, P1-5). Every caller is behind the
 * switch codex_triage. Reads open meeting actions (source 'ava', not done,
 * live) the viewer can see, their meetings (client_notes) and the clients'
 * plans for suggestions. Writes go through the bulk route.
 */
import "server-only"

import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import { taskVisibilityCondition } from "@/lib/codex/taskVisibility"
import {
  TRIAGE_TASKS_MAX,
  groupTriage,
  type TriageGroup,
  type TriageNote,
  type TriagePlan,
  type TriageTask,
} from "@/lib/codex/triage"
import { normaliseEmail } from "@/lib/email/address"

const { tasks, clientNotes, mediaPlanMasters } = schema

export type TriageRead = { groups: TriageGroup[]; total: number; truncated: boolean }

/** Open meeting actions the viewer can see, grouped by assignee and meeting. */
export async function readTriage(viewerEmail: string, database: Db = db): Promise<TriageRead> {
  const visible = await taskVisibilityCondition(database, normaliseEmail(viewerEmail))
  const rows = await database
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      assigneeEmail: tasks.assigneeEmail,
      assigneeName: tasks.assigneeName,
      clientId: tasks.clientId,
      mbaNumber: tasks.mbaNumber,
      createdAt: tasks.createdAt,
      lastActivityAt: sql<string>`greatest(${tasks.createdAt}, coalesce(${tasks.updatedAt}, ${tasks.createdAt}))`,
      noteId: tasks.sourceNoteId,
    })
    .from(tasks)
    .where(and(eq(tasks.source, "ava"), ne(tasks.status, "done"), isNull(tasks.deletedAt), visible))
    .orderBy(asc(tasks.createdAt), asc(tasks.id))
    .limit(TRIAGE_TASKS_MAX + 1)

  const truncated = rows.length > TRIAGE_TASKS_MAX
  const list: TriageTask[] = rows.slice(0, TRIAGE_TASKS_MAX).map((r) => ({
    id: Number(r.id),
    title: r.title,
    status: r.status,
    assignee_email: r.assigneeEmail,
    assignee_name: r.assigneeName,
    client_id: r.clientId == null ? null : Number(r.clientId),
    mba_number: r.mbaNumber,
    created_at: r.createdAt,
    last_activity_at: new Date(r.lastActivityAt).toISOString(),
    note_id: r.noteId == null ? null : Number(r.noteId),
  }))

  const noteIds = [...new Set(list.map((t) => t.note_id).filter((n): n is number => n != null))]
  const notes = new Map<number, TriageNote>()
  if (noteIds.length) {
    const noteRows = await database
      .select({ id: clientNotes.id, title: clientNotes.title, meetingDate: clientNotes.meetingDate, clientId: clientNotes.clientId })
      .from(clientNotes)
      .where(inArray(clientNotes.id, noteIds))
    for (const n of noteRows) {
      notes.set(Number(n.id), {
        id: Number(n.id),
        title: n.title,
        meeting_date: n.meetingDate,
        client_id: n.clientId == null ? null : Number(n.clientId),
      })
    }
  }

  const clientIds = [
    ...new Set(
      [...list.map((t) => t.client_id), ...[...notes.values()].map((n) => n.client_id)].filter((n): n is number => n != null),
    ),
  ]
  const plansByClient = new Map<number, TriagePlan[]>()
  if (clientIds.length) {
    const planRows = await database
      .select({
        mba: mediaPlanMasters.mbaNumber,
        campaign: mediaPlanMasters.campaignName,
        clientId: mediaPlanMasters.clientId,
        start: mediaPlanMasters.campaignStartDate,
        end: mediaPlanMasters.campaignEndDate,
      })
      .from(mediaPlanMasters)
      .where(inArray(mediaPlanMasters.clientId, clientIds))
    for (const p of planRows) {
      if (p.clientId == null) continue
      const id = Number(p.clientId)
      const plans = plansByClient.get(id) ?? []
      plans.push({ mba_number: p.mba, campaign_name: p.campaign, client_id: id, start_date: p.start, end_date: p.end })
      plansByClient.set(id, plans)
    }
  }

  return { groups: groupTriage(list, notes, plansByClient), total: list.length, truncated }
}

export type BulkMbaCheck = { ok: true; mbaNumber: string } | { ok: false; id?: number; message: string }

/**
 * For a bulk "set MBA": the MBA as the plan spells it, provided it exists
 * and every task given belongs to that plan's client. A task with another
 * client (or none) refuses the whole batch.
 */
export async function checkBulkMba(ids: readonly number[], mba: string, database: Db = db): Promise<BulkMbaCheck> {
  const [plan] = await database
    .select({ mba: mediaPlanMasters.mbaNumber, clientId: mediaPlanMasters.clientId })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = ${mba.trim().toLowerCase()}`)
    .limit(1)
  if (!plan || plan.clientId == null) return { ok: false, message: `MBA ${mba} was not found.` }
  const rows = await database
    .select({ id: tasks.id, clientId: tasks.clientId })
    .from(tasks)
    .where(and(inArray(tasks.id, [...ids]), isNull(tasks.deletedAt)))
  const clientOf = new Map(rows.map((r) => [Number(r.id), r.clientId == null ? null : Number(r.clientId)]))
  for (const id of ids) {
    if (!clientOf.has(id)) return { ok: false, id, message: `Task ${id} was not found.` }
    if (clientOf.get(id) !== Number(plan.clientId)) {
      return { ok: false, id, message: `Task ${id} is for another client than ${plan.mba}.` }
    }
  }
  return { ok: true, mbaNumber: plan.mba }
}
