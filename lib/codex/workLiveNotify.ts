/**
 * Fixes and features (0171, 0172; Luke 15 Dec 2026, Q607): when an item goes
 * Live, a bell notice to each staff person who raised it. Kind `work_live`,
 * target `work_status` = the item's key. Bell only: the digest leaves these
 * out (notificationsRepo). Active roster members by primary email, behind
 * the same switch as every Codex notice (`codex_notifications`). Never
 * throws: the run's save stands.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"
import { notifyEnabled } from "@/lib/codex/notify"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { resolveRosterAddress } from "@/lib/codex/rosterResolve"
import { normaliseEmail } from "@/lib/email/address"

const NOTICES_MARKER = "0172_work_status_notices"

/** Rows written (0 when off, before 0172, or on any failure). */
export async function notifyWorkLive(live: ReadonlyArray<{ key: string; emails: readonly string[] }>, database: Db = db): Promise<number> {
  if (!live.some((l) => l.emails.length)) return 0
  try {
    if (!(await notifyEnabled())) return 0
    if (!(await isMarkerApplied(NOTICES_MARKER, database))) return 0
    const roster = await loadRosterPeople(database)
    const rows = live.flatMap((l) => {
      const people = l.emails.map((email) => {
        const match = resolveRosterAddress(email, roster, { aliases: true })
        return match.kind === "unique" ? normaliseEmail(match.member.email) : null
      })
      return [...new Set(people)].filter((e): e is string => !!e).map((email) => ({ key: l.key, email }))
    })
    if (rows.length === 0) return 0
    await database.execute(sql`
      INSERT INTO public.codex_notifications (recipient_email, kind, actor_email, target_kind, target_ref)
      VALUES ${sql.join(
        rows.map((r) => sql`(${r.email}, 'work_live', NULL, 'work_status', ${r.key})`),
        sql`, `
      )}`)
    return rows.length
  } catch (err) {
    console.warn("[work-status] live notices failed", err)
    return 0
  }
}
