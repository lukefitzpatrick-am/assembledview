/**
 * Contract end alerts (0179, Luke 16 Dec 2026, Q746 to Q749): a bell notice to each admin for every
 * client term in its 90-day alert window. Kind `ending_soon`, target `client`, target_ref from
 * `endingRef` (lib/clientOnboarding/contracts/ending.ts). One notice per admin per ref, so the
 * daily run never repeats one, and a term that rolls over (a new end date) alerts again. Bell
 * only: the digest leaves these out (notificationsRepo), and nothing is emailed. Admins are the
 * Auth0 admin role, matched to active roster members by primary email. Behind the same switch as
 * every Codex notice (`codex_notifications`). Called only by /api/cron/client-endings.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { listAuth0RoleUserEmails } from "@/lib/api/auth0Management"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { notifyEnabled } from "@/lib/codex/notify"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { resolveRosterAddress } from "@/lib/codex/rosterResolve"
import { isMarkerApplied } from "@/lib/db/markers"
import { normaliseEmail } from "@/lib/email/address"

const NOTICES_MARKER = "0179_client_ending_notices"

export type EndingNoticeRun = { skipped?: string; admins: number; written: number }

/** `refs`: the target_ref of each term due today. Throws only on a failed admin list or insert (the cron reports it). */
export async function notifyEndingSoon(refs: readonly string[], database: Db = db): Promise<EndingNoticeRun> {
  const unique = [...new Set(refs)].filter((r) => r.length >= 1 && r.length <= 100)
  if (unique.length === 0) return { admins: 0, written: 0 }
  if (!(await notifyEnabled())) return { skipped: "codex_notifications off", admins: 0, written: 0 }
  if (!(await isMarkerApplied(NOTICES_MARKER, database))) return { skipped: "0179 not applied", admins: 0, written: 0 }
  const roster = await loadRosterPeople(database)
  const admins = [
    ...new Set(
      (await listAuth0RoleUserEmails("admin")).map((email) => {
        const match = resolveRosterAddress(email, roster, { aliases: true })
        return match.kind === "unique" ? normaliseEmail(match.member.email) : null
      }),
    ),
  ].filter((e): e is string => !!e)
  if (admins.length === 0) return { skipped: "no admins on the roster", admins: 0, written: 0 }
  const pairs = admins.flatMap((email) => unique.map((ref) => sql`(${email}::text, ${ref}::text)`))
  const written = executeRows(
    await database.execute(sql`
      INSERT INTO public.codex_notifications (recipient_email, kind, actor_email, target_kind, target_ref)
      SELECT v.email, 'ending_soon', NULL, 'client', v.ref
        FROM (VALUES ${sql.join(pairs, sql`, `)}) AS v(email, ref)
       WHERE NOT EXISTS (
         SELECT 1 FROM public.codex_notifications n
          WHERE n.recipient_email = v.email AND n.target_kind = 'client' AND n.target_ref = v.ref)
      RETURNING id`),
  )
  return { admins: admins.length, written: written.length }
}
