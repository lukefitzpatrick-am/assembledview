/**
 * Codex work view shapes (roadmap phase 1, P1-7): what GET /api/codex/work
 * answers for one client or MBA. Types only, a read module, so pages outside
 * Tasks can show it read only (decision 3 B). The read is
 * lib/codex/workViewRepo.ts.
 */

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

/** A task linked to a client or MBA (GET /api/codex/links). */
export type WorkLinkedTask = { id: number; title: string; status: string }

/** Where Tasks opens filtered to this client or MBA. */
export function workTasksHref(kind: "client" | "mba", ref: string): string {
  return kind === "mba" ? `/tasks?mba=${encodeURIComponent(ref)}` : `/tasks?client=${encodeURIComponent(ref)}`
}
