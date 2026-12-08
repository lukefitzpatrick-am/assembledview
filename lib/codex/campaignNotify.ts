/**
 * Followed campaigns (0138, 0139; Luke 8 Dec 2026, Q133 to Q135): after a plan
 * save commits, tell the campaign's followers in the bell and the daily
 * email. One row per follower: `plan_published` or `plan_saved`, task_id
 * NULL, the campaign's MBA and the version number. Never the person who
 * saved, only active roster members by primary email (a follow stored under
 * an alias reaches its owner), behind the same switch as every Codex notice
 * (`codex_notifications`). A follower who still has the same notice unread
 * (a draft saved again as the same version) is not told twice. Never throws:
 * the save stands.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { CAMPAIGN_NOTICES_MARKER } from "@/lib/campaignFollows/markers"
import { canonicalMba, listCampaignFollowers } from "@/lib/campaignFollows/store.server"
import { isMarkerApplied } from "@/lib/db/markers"
import { notifyEnabled } from "@/lib/codex/notify"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { resolveRosterAddress } from "@/lib/codex/rosterResolve"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { normaliseEmail } from "@/lib/email/address"

export type CampaignChange = {
  mbaNumber: string
  versionNumber: number
  published: boolean
  /** The person who saved (their login), or null. */
  actor: string | null
}

/** Rows written (0 when off, before 0138 or 0139, or on any failure). */
export async function notifyCampaignChange(change: CampaignChange, database: Db = db): Promise<number> {
  try {
    if (!(await notifyEnabled())) return 0
    if (!(await isMarkerApplied(CAMPAIGN_NOTICES_MARKER, database))) return 0
    const followers = (await listCampaignFollowers(change.mbaNumber, database)) ?? []
    if (followers.length === 0) return 0
    const roster = await loadRosterPeople(database)
    const primary = (email: string | null): string | null => {
      const match = resolveRosterAddress(email, roster, { aliases: true })
      return match.kind === "unique" ? normaliseEmail(match.member.email) : null
    }
    const actor = primary(change.actor) ?? (normaliseEmail(change.actor) || null)
    const recipients = [...new Set(followers.map(primary))].filter((e): e is string => e != null && e !== actor)
    if (recipients.length === 0) return 0
    const mba = await canonicalMba(database, change.mbaNumber)
    if (!mba) return 0
    const kind = change.published ? "plan_published" : "plan_saved"
    // Raw SQL: the Drizzle mirror leaves out the 0139 columns until 0139 is applied (C-540).
    const rows = executeRows(
      await database.execute(sql`
        INSERT INTO public.codex_notifications (recipient_email, kind, task_id, actor_email, mba_number, version_number)
        SELECT r.email, ${kind}, NULL, ${actor}, ${mba}, ${change.versionNumber}::int
          FROM unnest(ARRAY[${sql.join(
            recipients.map((e) => sql`${e}`),
            sql`, `
          )}]::text[]) AS r(email)
         WHERE NOT EXISTS (
           SELECT 1 FROM public.codex_notifications n
            WHERE n.recipient_email = r.email AND n.kind = ${kind} AND n.mba_number = ${mba}
              AND n.version_number = ${change.versionNumber}::int AND n.read_at IS NULL)
        RETURNING id
      `)
    )
    return rows.length
  } catch (err) {
    console.error("[campaign-notify] plan change not notified", err)
    return 0
  }
}
