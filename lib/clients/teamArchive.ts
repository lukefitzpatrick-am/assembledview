/**
 * The client's Microsoft 365 Team is archived 60 days after the client (Q708). Pure.
 * One Team can serve every client sharing a code, so it is archived only when all of them are
 * archived, 60 days after the latest. Restoring a client unarchives a Team AV archived itself.
 */
import { melbourneParts } from "@/lib/dates/melbourne"

export const TEAM_ARCHIVE_AFTER_DAYS = 60

/** Melbourne date the Team is archived for a client archived at `archivedAt`. */
export function teamArchiveDueOn(archivedAt: string): string {
  const d = new Date(`${melbourneParts(new Date(archivedAt)).ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + TEAM_ARCHIVE_AFTER_DAYS)
  return d.toISOString().slice(0, 10)
}

export type TeamLastAction = { action: "team_archived" | "team_unarchived"; outcome: "success" | "skipped" } | null

export type TeamArchiveInput = {
  /** archived_at of every client with this code; null for an active one. */
  archivedAts: (string | null)[]
  /** AV's latest Team archive or unarchive for this code (success or skipped). */
  last: TeamLastAction
}

export function teamArchiveAction(t: TeamArchiveInput, today: string): "archive" | "unarchive" | null {
  const allArchived = t.archivedAts.length > 0 && t.archivedAts.every((a) => a != null)
  if (allArchived) {
    const latest = (t.archivedAts as string[]).reduce((a, b) => (a > b ? a : b))
    return teamArchiveDueOn(latest) <= today && t.last?.action !== "team_archived" ? "archive" : null
  }
  return t.last?.action === "team_archived" ? "unarchive" : null
}
