/**
 * Codex work view read (roadmap phase 1, P1-7, switch codex_work_views): what
 * the team is doing about one client or MBA, beside the Tasks list filtered
 * to it. Recent meetings with their open actions, and for a client its plans
 * live now or next with open task counts (for an MBA, its own plan). Task
 * counts follow the shared visibility rule. Read only; tasks are listed by
 * the Tasks list itself and links by GET /api/codex/links.
 */
import "server-only"

import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import { taskVisibilityCondition } from "@/lib/codex/taskVisibility"
import { normaliseEmail } from "@/lib/email/address"

const { tasks, clientNotes, mediaPlanMasters } = schema

export const WORK_MEETINGS_MAX = 10
export const WORK_PLANS_MAX = 10

export type WorkMeeting = {
  id: number
  title: string | null
  meeting_date: string | null
  transcript_url: string | null
  open_actions: number
}

export type WorkPlan = {
  mba_number: string
  campaign_name: string | null
  start_date: string | null
  end_date: string | null
  open_tasks: number
}

export type WorkView = {
  kind: "client" | "mba"
  ref: string
  client_id: number | null
  meetings: WorkMeeting[]
  plans: WorkPlan[]
}

/** Null when the MBA is unknown. `today` is the Sydney civil date (YYYY-MM-DD). */
export async function readWorkView(
  kind: "client" | "mba",
  ref: string,
  viewerEmail: string,
  today: string,
  database: Db = db,
): Promise<WorkView | null> {
  const visible = await taskVisibilityCondition(database, normaliseEmail(viewerEmail))
  let clientId: number | null = null
  let planRows: Array<{ mba: string; campaign: string | null; start: string | null; end: string | null }> = []

  if (kind === "mba") {
    const [plan] = await database
      .select({
        mba: mediaPlanMasters.mbaNumber,
        campaign: mediaPlanMasters.campaignName,
        start: mediaPlanMasters.campaignStartDate,
        end: mediaPlanMasters.campaignEndDate,
        clientId: mediaPlanMasters.clientId,
      })
      .from(mediaPlanMasters)
      .where(sql`lower(${mediaPlanMasters.mbaNumber}) = ${ref.toLowerCase()}`)
      .limit(1)
    if (!plan) return null
    clientId = plan.clientId == null ? null : Number(plan.clientId)
    planRows = [plan]
    ref = plan.mba
  } else {
    clientId = Number(ref)
    planRows = await database
      .select({
        mba: mediaPlanMasters.mbaNumber,
        campaign: mediaPlanMasters.campaignName,
        start: mediaPlanMasters.campaignStartDate,
        end: mediaPlanMasters.campaignEndDate,
      })
      .from(mediaPlanMasters)
      .where(
        and(
          eq(mediaPlanMasters.clientId, clientId),
          or(isNull(mediaPlanMasters.campaignEndDate), gte(mediaPlanMasters.campaignEndDate, today)),
        ),
      )
      .orderBy(sql`${mediaPlanMasters.campaignStartDate} asc nulls last`, mediaPlanMasters.mbaNumber)
      .limit(WORK_PLANS_MAX)
  }

  const meetingWhere =
    kind === "mba" ? sql`lower(${clientNotes.mbaNumber}) = ${ref.toLowerCase()}` : eq(clientNotes.clientId, Number(ref))
  const meetingRows = await database
    .select({ id: clientNotes.id, title: clientNotes.title, date: clientNotes.meetingDate, transcript: clientNotes.transcriptUrl })
    .from(clientNotes)
    .where(meetingWhere)
    .orderBy(sql`${clientNotes.meetingDate} desc nulls last`, desc(clientNotes.id))
    .limit(WORK_MEETINGS_MAX)

  const open = and(ne(tasks.status, "done"), isNull(tasks.deletedAt), visible)
  const noteIds = meetingRows.map((m) => Number(m.id))
  const actionsBy = new Map<number, number>()
  if (noteIds.length) {
    const rows = await database
      .select({ noteId: tasks.sourceNoteId, n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(and(inArray(tasks.sourceNoteId, noteIds), open))
      .groupBy(tasks.sourceNoteId)
    for (const r of rows) if (r.noteId != null) actionsBy.set(Number(r.noteId), Number(r.n))
  }

  const mbas = planRows.map((p) => p.mba.toLowerCase())
  const tasksBy = new Map<string, number>()
  if (mbas.length) {
    const rows = await database
      .select({ mba: sql<string>`lower(${tasks.mbaNumber})`, n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(and(inArray(sql`lower(${tasks.mbaNumber})`, mbas), open))
      .groupBy(sql`lower(${tasks.mbaNumber})`)
    for (const r of rows) tasksBy.set(r.mba, Number(r.n))
  }

  return {
    kind,
    ref,
    client_id: clientId,
    meetings: meetingRows.map((m) => ({
      id: Number(m.id),
      title: m.title,
      meeting_date: m.date,
      transcript_url: m.transcript,
      open_actions: actionsBy.get(Number(m.id)) ?? 0,
    })),
    plans: planRows.map((p) => ({
      mba_number: p.mba,
      campaign_name: p.campaign,
      start_date: p.start,
      end_date: p.end,
      open_tasks: tasksBy.get(p.mba.toLowerCase()) ?? 0,
    })),
  }
}
