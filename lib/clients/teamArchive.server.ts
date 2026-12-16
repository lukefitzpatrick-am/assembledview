/**
 * Daily: archive the Team of a client archived 60 days ago, unarchive it when the client is
 * restored (Q708). Teams' own archive: read only, nothing deleted. Only AV's own archive is
 * undone; a Team a person archived in Teams is left as it is. Every call is in m365_provisioning_log.
 */
import "server-only"

import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links } from "@/db/schema"
import { teamArchiveAction, type TeamLastAction } from "@/lib/clients/teamArchive"
import { log, preflight } from "@/lib/m365/links/campaignFolders.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { rowsOf } from "@/lib/xero/dbRows"

const ACTOR = "cron:client-team-archive"

export type TeamArchiveRun = { archived: number; unarchived: number; skipped: number; failed: number } | { skipped: string }

export async function runClientTeamArchive(today: string): Promise<TeamArchiveRun> {
  const pre = await preflight()
  if (pre) return { skipped: pre.error }
  const db = getDb()
  const [clientRows, links, lastRows] = await Promise.all([
    db
      .select({ code: sql<string>`lower(btrim(${clients.mbaidentifier}))`, archivedAt: clients.archivedAt })
      .from(clients)
      .where(sql`coalesce(btrim(${clients.mbaidentifier}), '') <> ''`),
    db
      .select({ code: sql<string>`lower(${m365Links.recordKey})`, teamId: m365Links.teamId })
      .from(m365Links)
      .where(and(eq(m365Links.recordType, "client"), isNull(m365Links.archivedAt), isNotNull(m365Links.teamId))),
    db
      .execute(sql`
        SELECT DISTINCT ON (entity_id) entity_id, action, outcome
        FROM m365_provisioning_log
        WHERE entity_type = 'client' AND action IN ('team_archived', 'team_unarchived') AND outcome IN ('success', 'skipped')
        ORDER BY entity_id, created_at DESC, id DESC
      `)
      .then((r) => rowsOf<{ entity_id: string; action: string; outcome: string }>(r)),
  ])
  const archivedAtsByCode = new Map<string, (string | null)[]>()
  for (const c of clientRows) archivedAtsByCode.set(c.code, [...(archivedAtsByCode.get(c.code) ?? []), c.archivedAt])
  const lastByCode = new Map(lastRows.map((r) => [r.entity_id, { action: r.action, outcome: r.outcome } as NonNullable<TeamLastAction>]))

  const out = { archived: 0, unarchived: 0, skipped: 0, failed: 0 }
  let writer: ReturnType<typeof provisioningClients>["writer"] | null = null
  for (const link of links) {
    const last = lastByCode.get(link.code) ?? null
    const action = teamArchiveAction({ archivedAts: archivedAtsByCode.get(link.code) ?? [], last }, today)
    if (!action || !link.teamId) continue
    writer ??= provisioningClients().writer
    try {
      if (action === "archive") {
        if (await writer.teamIsArchived(link.teamId)) {
          await log(link.code, ACTOR, "team_archived", "skipped", "Already archived in Teams; AV will not unarchive it.", "client")
          out.skipped++
        } else {
          await writer.archiveTeam(link.teamId)
          await log(link.code, ACTOR, "team_archived", "success", undefined, "client")
          out.archived++
        }
      } else if (last?.outcome !== "success") {
        // A person archived it in Teams: restoring the client leaves the Team alone.
        await log(link.code, ACTOR, "team_unarchived", "skipped", "Archived in Teams by a person; left as it is.", "client")
        out.skipped++
      } else {
        await writer.unarchiveTeam(link.teamId)
        await log(link.code, ACTOR, "team_unarchived", "success", undefined, "client")
        out.unarchived++
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await log(link.code, ACTOR, action === "archive" ? "team_archived" : "team_unarchived", "failure", message.slice(0, 500), "client")
      out.failed++
    }
  }
  return out
}
