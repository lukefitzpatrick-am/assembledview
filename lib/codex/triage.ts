/**
 * Codex triage (roadmap phase 1, P1-5, switch codex_triage): pure rules for
 * sorting open meeting actions (tasks with source 'ava', made from Fireflies
 * meetings). Groups by assignee then meeting, picks the stale ones, and
 * suggests the client's plans that were live on the meeting date. A
 * suggestion is never applied without a person choosing it.
 */
import { toMelbourneDateString } from "@/lib/dates/melbourne"

export const TRIAGE_STALE_DAYS_DEFAULT = 30
export const TRIAGE_STALE_DAYS_MAX = 365
/** The read returns at most this many open meeting actions. */
export const TRIAGE_TASKS_MAX = 1000
/** Plans suggested per meeting. */
export const TRIAGE_SUGGESTIONS_MAX = 3

export type TriageTask = {
  id: number
  title: string
  status: string
  assignee_email: string | null
  assignee_name: string | null
  client_id: number | null
  mba_number: string | null
  created_at: string
  /** The later of created and last updated. */
  last_activity_at: string
  note_id: number | null
}

export type TriagePlan = {
  mba_number: string
  campaign_name: string | null
  client_id: number
  start_date: string | null
  end_date: string | null
}

export type TriageMeeting = {
  note_id: number | null
  title: string | null
  meeting_date: string | null
  client_id: number | null
  tasks: TriageTask[]
  /** The client's plans live on the meeting date, latest start first. */
  suggested: TriagePlan[]
}

export type TriageGroup = {
  assignee_email: string | null
  assignee_name: string | null
  count: number
  meetings: TriageMeeting[]
}

export type TriageNote = { id: number; title: string | null; meeting_date: string | null; client_id: number | null }

/** Days for "older than": a whole number 1 to 365, else the default 30. */
export function parseStaleDays(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : NaN
  return Number.isInteger(n) && n >= 1 && n <= TRIAGE_STALE_DAYS_MAX ? n : TRIAGE_STALE_DAYS_DEFAULT
}

/** True when the task has had no activity for `days` days at `now`. */
export function isStale(task: Pick<TriageTask, "last_activity_at">, days: number, now: Date): boolean {
  const at = Date.parse(task.last_activity_at)
  return Number.isFinite(at) && at < now.getTime() - days * 86_400_000
}

/** Ids of the stale tasks, in the order given. */
export function staleIds(tasks: readonly TriageTask[], days: number, now: Date): number[] {
  return tasks.filter((t) => isStale(t, days, now)).map((t) => t.id)
}

/** The Sydney civil date of an instant, or null. */
export function meetingDay(instant: string | null): string | null {
  if (!instant) return null
  const d = new Date(instant)
  return Number.isNaN(d.getTime()) ? null : toMelbourneDateString(d)
}

/** Plans live on `day` (start and end inclusive; a missing end is open), latest start first, at most 3. */
export function livePlansOn(plans: readonly TriagePlan[], day: string | null): TriagePlan[] {
  if (!day) return []
  return plans
    .filter((p) => p.start_date != null && p.start_date <= day && (p.end_date == null || p.end_date >= day))
    .sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? "") || a.mba_number.localeCompare(b.mba_number))
    .slice(0, TRIAGE_SUGGESTIONS_MAX)
}

function assigneeKey(t: TriageTask): string {
  return t.assignee_email?.trim().toLowerCase() || ""
}

/**
 * Groups by assignee (most tasks first, unassigned last), then by meeting
 * (newest first), tasks oldest first within a meeting.
 */
export function groupTriage(
  tasks: readonly TriageTask[],
  notes: ReadonlyMap<number, TriageNote>,
  plansByClient: ReadonlyMap<number, readonly TriagePlan[]>,
): TriageGroup[] {
  const groups = new Map<string, { email: string | null; name: string | null; meetings: Map<string, TriageTask[]> }>()
  for (const t of tasks) {
    const key = assigneeKey(t)
    let g = groups.get(key)
    if (!g) {
      g = { email: t.assignee_email?.trim() || null, name: t.assignee_name?.trim() || null, meetings: new Map() }
      groups.set(key, g)
    }
    if (!g.name && t.assignee_name?.trim()) g.name = t.assignee_name.trim()
    const mkey = t.note_id == null ? "none" : String(t.note_id)
    const list = g.meetings.get(mkey) ?? []
    list.push(t)
    g.meetings.set(mkey, list)
  }

  const out: TriageGroup[] = []
  for (const g of groups.values()) {
    const meetings: TriageMeeting[] = []
    for (const [mkey, list] of g.meetings) {
      const note = mkey === "none" ? undefined : notes.get(Number(mkey))
      const clientId = note?.client_id ?? list[0]?.client_id ?? null
      list.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
      meetings.push({
        note_id: note?.id ?? null,
        title: note?.title ?? null,
        meeting_date: note?.meeting_date ?? null,
        client_id: clientId,
        tasks: list,
        suggested: clientId == null ? [] : livePlansOn(plansByClient.get(clientId) ?? [], meetingDay(note?.meeting_date ?? null)),
      })
    }
    meetings.sort((a, b) => (b.meeting_date ?? "").localeCompare(a.meeting_date ?? "") || (a.note_id ?? 0) - (b.note_id ?? 0))
    out.push({ assignee_email: g.email, assignee_name: g.name, count: meetings.reduce((n, m) => n + m.tasks.length, 0), meetings })
  }
  return out.sort((a, b) => {
    if (!a.assignee_email !== !b.assignee_email) return a.assignee_email ? -1 : 1
    return b.count - a.count || (a.assignee_name ?? a.assignee_email ?? "").localeCompare(b.assignee_name ?? b.assignee_email ?? "")
  })
}

/** Ids split into batches the bulk route accepts (1 to 200). */
export function bulkBatches(ids: readonly number[], size = 200): number[][] {
  const out: number[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}
