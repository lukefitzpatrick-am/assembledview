/**
 * Codex phase 3: shared store helpers for notes, decisions and threads.
 * - `scopeExists`: the client or MBA a note, decision or thread is on.
 * - `writeTargetNotifications`: bell rows about a note or a thread (no task),
 *   written only for the primary email of an active roster member and never
 *   for the actor. Callers pass `notify` (the codex_notifications switch).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { schema, type Db } from "@/db"
import { codexClientExists } from "@/lib/codex/clientExists"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import type { CodexScope } from "@/lib/codex/notes"
import { activeRosterCheck, type NotificationKind } from "@/lib/codex/notifications"
import type { DbExecutor } from "@/lib/codex/repo"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { rosterDisplayName } from "@/lib/codex/rosterResolve"
import { displayNameFromEmail, normaliseEmail } from "@/lib/email/address"

const { mediaPlanMasters, teamMembers } = schema

/** Does the client or MBA exist? MBA numbers match case-insensitively. */
export async function scopeExists(database: DbExecutor, scope: CodexScope): Promise<boolean> {
  if (scope.kind === "client") return codexClientExists(Number(scope.ref), database as Db)
  const [row] = await database
    .select({ mba: mediaPlanMasters.mbaNumber })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = ${scope.ref}`)
    .limit(1)
  return row != null
}

/** The MBA numbers among `tokens` that exist, as the master spells them (first 10). */
export async function existingMbas(database: DbExecutor, tokens: readonly string[]): Promise<string[]> {
  const keys = [...new Set(tokens.map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z0-9][a-z0-9._-]{0,39}$/.test(t)))].slice(0, 10)
  if (keys.length === 0) return []
  const rows = await database
    .select({ mba: mediaPlanMasters.mbaNumber })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`)
  return [...new Set(rows.map((r) => String(r.mba)))]
}

/** Roster display names by lower-case email. */
export async function rosterNameMap(database: DbExecutor): Promise<Map<string, string>> {
  const rows = await database.select({ email: teamMembers.email, name: teamMembers.name }).from(teamMembers)
  return new Map(rows.map((r) => [normaliseEmail(r.email), rosterDisplayName(r)]))
}

export function nameFor(names: ReadonlyMap<string, string>, email: string | null | undefined): string | null {
  const e = normaliseEmail(email ?? "")
  return e ? (names.get(e) ?? displayNameFromEmail(e)) : null
}

/** Writes one bell row per recipient about a note or thread. Returns the rows written. */
export async function writeTargetNotifications(
  database: DbExecutor,
  args: { kind: Extract<NotificationKind, "mentioned" | "commented">; targetKind: "note" | "thread"; targetRef: string; actor: string; recipients: readonly string[] },
): Promise<number> {
  const actor = normaliseEmail(args.actor)
  const onRoster = activeRosterCheck(await loadRosterPeople(database))
  const to = [...new Set(args.recipients.map((r) => normaliseEmail(r)))].filter((r) => r && r !== actor && onRoster(r))
  let written = 0
  for (const email of to) {
    const rows = executeRows(
      await database.execute(sql`
        INSERT INTO public.codex_notifications (recipient_email, kind, task_id, actor_email, target_kind, target_ref)
        VALUES (${email}, ${args.kind}, NULL, ${actor || null}, ${args.targetKind}, ${args.targetRef})
        RETURNING id`),
    )
    written += rows.length
  }
  return written
}
