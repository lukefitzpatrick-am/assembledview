/**
 * Codex notifications store (B41): the bell (list, unread count, mark read),
 * the digest switch per person, and the daily run (due tomorrow and overdue
 * reminders, then the email digest). Behind `codex_notifications` (routes
 * and the cron check), which needs codex_projects and so the 0118 marker
 * (B48: nothing here checks it).
 *
 * A notification shows only while its task is live and the recipient can
 * still see the task's project (a private project they were removed from
 * drops out of the bell and the digest). Phase 3 (after marker 0129): a
 * notification about a note (while the note is live) or a client or MBA
 * thread has no task and opens that work view (`targetPath`). A plan notice
 * (0139, followed campaigns) has no task: it shows while its campaign exists.
 */
import "server-only"

import { sql, type SQL } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import {
  digestEnabled,
  digestSubject,
  endingSoonText,
  groupDigest,
  isNotificationKind,
  isQuietHours,
  notificationPath,
  notificationText,
  reminderDates,
  targetPath,
  type DigestEmail,
  type DigestRow,
  type NotificationKind,
} from "@/lib/codex/notifications"
import { loadTaskFacts, writeNotifications } from "@/lib/codex/notify"
import { primaryEmailFor } from "@/lib/codex/collabRepo"
import { isMarkerApplied } from "@/lib/db/markers"
import { isFeatureOn } from "@/lib/features/server"
import { CAMPAIGN_NOTICES_MARKER } from "@/lib/campaignFollows/markers"
import { looksLikeEmail } from "@/lib/codex/rosterResolve"
import type { AccessIdentity } from "@/lib/codex/projects"
import { loadAccessIdentity, taskVisibleSql } from "@/lib/codex/taskVisibility"
import { normaliseEmail, displayNameFromEmail } from "@/lib/email/address"

const { codexNotificationPrefs } = schema

export const BELL_LIMIT_DEFAULT = 30
export const BELL_LIMIT_MAX = 100
/** The digest covers notifications from the last week at most. */
export const DIGEST_LOOKBACK_DAYS = 7
/** A run sends at most this many notifications in all (the rest wait for the next day). */
export const DIGEST_ROWS_MAX = 5000

export type BellItem = {
  id: number
  kind: NotificationKind
  /** 0 for a note or thread notification (phase 3); null on a plan notice (0139). */
  task_id: number | null
  /** Where the item opens: the task, a note or thread on its client or MBA, or the campaign's plan. */
  href: string
  /** The task's title, or the campaign's name on a plan notice. */
  task_title: string
  actor_email: string | null
  actor_name: string | null
  text: string
  created_at: string
  read_at: string | null
}

export type BellPayload = { items: BellItem[]; unread: number; email_digest: boolean }

/**
 * C-265 (B43): the person the bell, mark read and the digest switch act for.
 * Notifications and prefs are stored by primary email (B41fix), so with
 * `codex_roster_aliases` on a login is resolved through the roster to its
 * primary email, as My Work and follow do (`primaryEmailFor`; no unique
 * active match: the login). Off, or a failed switch read: the login as typed
 * (lower case), as before.
 */
export async function bellPerson(database: Db, login: string): Promise<string> {
  let aliases = false
  try {
    aliases = await isFeatureOn("codex_roster_aliases")
  } catch {
    aliases = false
  }
  return aliases ? primaryEmailFor(database, login, true) : normaliseEmail(login)
}

/**
 * SQL: notification `n` (or the bare table) is addressed to `person`: their
 * primary email, or (aliases on) any alias `identity` maps to them, so a row
 * written to an alias before B41fix still reaches them. Off: the address alone.
 */
function addressedTo(column: SQL, person: string, identity: AccessIdentity): SQL {
  const addresses = [person, ...[...identity].filter(([, primary]) => primary === person).map(([alias]) => alias)]
  return sql`${column} IN (${sql.join(
    addresses.map((a) => sql`${a}`),
    sql`, `
  )})`
}

/**
 * SQL: notification `n` on live task `t` that `recipient` may see. The
 * private-project rule is the shared one (`taskVisibleSql`, B42), with the
 * alias map (F4).
 */
function visibleToRecipient(recipient: SQL, identity: AccessIdentity): SQL {
  return sql`t.deleted_at IS NULL AND ${taskVisibleSql(sql`t.project_id`, recipient, identity)}`
}


/**
 * The extra columns, and FROM through WHERE (joins, the actor's roster row and
 * the visibility test) for notification `n`; callers add `AND ...`. After
 * 0139 a plan notice (task_id NULL) joins its campaign `m` and shows while
 * the campaign exists; before it, the B41 query as it was.
 */
async function noticeSource(recipient: SQL, identity: AccessIdentity, database: Db): Promise<{ cols: SQL; fromWhere: SQL }> {
  if (!(await isMarkerApplied(CAMPAIGN_NOTICES_MARKER, database))) {
    return {
      cols: sql`t.title AS task_title, NULL::text AS mba_number, NULL::int AS version_number`,
      fromWhere: sql`public.codex_notifications n
        JOIN public.tasks t ON t.id = n.task_id
        LEFT JOIN public.team_members tm ON lower(tm.email) = n.actor_email
       WHERE ${visibleToRecipient(recipient, identity)}`,
    }
  }
  return {
    cols: sql`coalesce(t.title, m.campaign_name, n.mba_number) AS task_title, n.mba_number, n.version_number`,
    fromWhere: sql`public.codex_notifications n
        LEFT JOIN public.tasks t ON t.id = n.task_id
        LEFT JOIN public.media_plan_masters m ON n.task_id IS NULL AND m.mba_number = n.mba_number
        LEFT JOIN public.team_members tm ON lower(tm.email) = n.actor_email
       WHERE ((n.task_id IS NULL AND m.id IS NOT NULL) OR (n.task_id IS NOT NULL AND ${visibleToRecipient(recipient, identity)}))`,
  }
}

function actorName(email: unknown, rosterName: unknown): string | null {
  if (email == null) return null
  const name = typeof rosterName === "string" ? rosterName.trim() : ""
  if (name && !looksLikeEmail(name)) return name
  return displayNameFromEmail(String(email)) || String(email)
}

/** A note or thread row's path, or null when it can't be placed (left out). */
function rowPath(r: Record<string, unknown>): string | null | undefined {
  if (r.target_kind == null) return undefined
  return targetPath(String(r.target_kind), String(r.target_ref ?? ""), (r.scope_kind as string | null) ?? null, (r.scope_ref as string | null) ?? null)
}

function bellItem(r: Record<string, unknown>): BellItem | null {
  if (!isNotificationKind(r.kind)) return null
  const path = rowPath(r)
  if (path === null) return null
  const name = actorName(r.actor_email, r.actor_roster_name)
  const title = String(r.task_title ?? "")
  const taskId = r.task_id == null ? null : Number(r.task_id)
  return {
    id: Number(r.id),
    kind: r.kind,
    task_id: taskId,
    href: path ?? notificationPath({ task_id: taskId, mba_number: r.mba_number == null ? null : String(r.mba_number) }),
    task_title: title,
    actor_email: r.actor_email == null ? null : String(r.actor_email),
    actor_name: name,
    text:
      r.kind === "ending_soon"
        ? endingSoonText(title, String(r.target_ref ?? ""))
        : notificationText(r.kind, name, title, r.version_number == null ? null : Number(r.version_number)),
    created_at: String(r.created_at ?? ""),
    read_at: r.read_at == null ? null : String(r.read_at),
  }
}

/** Phase 3 (0129): notifications about a note or thread exist only after this marker. */
const NOTES_MARKER = "0129_codex_notes"
/** Fixes and features (0171): "... is now live" bell notices. Bell only, never the digest email (Q607). */
const WORK_STATUS_MARKER = "0171_work_status"
/** Contract end alerts (0179, Q746 to Q749): "... ends soon" bell notices to admins. Bell only, never the digest email. */
const CLIENT_ENDING_MARKER = "0179_client_ending_notices"

/**
 * SQL: phase 3 notification rows (a note or a thread, no task) matching
 * `where`, shaped like the task rows: task_id 0, the note's title or the
 * thread's client or MBA as `task_title`, plus target and scope columns. A
 * note that was deleted drops out.
 */
function targetRowsSql(columns: SQL, where: SQL, workStatus = false, clientEnding = false): SQL {
  return sql`
    SELECT ${columns}, 0::bigint AS task_id,
           CASE WHEN n.target_kind = 'note' THEN cn.title
                WHEN n.target_kind = 'brief' THEN (SELECT c.mp_client_name FROM public.clients c WHERE c.id::text = split_part(n.target_ref, ':', 2))
                ${workStatus ? sql`WHEN n.target_kind = 'work_status' THEN (SELECT coalesce(w.title_override, w.title) FROM public.work_status_items w WHERE w.key = n.target_ref)` : sql``}
                ${clientEnding ? sql`WHEN n.target_kind = 'client' THEN (SELECT c.mp_client_name FROM public.clients c WHERE c.id::text = split_part(n.target_ref, ':', 2))` : sql``}
                ELSE coalesce(
                  (SELECT m.mba_number FROM public.media_plan_masters m
                    WHERE split_part(n.target_ref, ':', 1) = 'mba' AND lower(m.mba_number) = split_part(n.target_ref, ':', 2) LIMIT 1),
                  (SELECT c.mp_client_name FROM public.clients c
                    WHERE split_part(n.target_ref, ':', 1) = 'client' AND c.id::text = split_part(n.target_ref, ':', 2)),
                  split_part(n.target_ref, ':', 2)) || ' thread'
           END AS task_title, NULL::text AS mba_number, NULL::int AS version_number,
           n.target_kind, n.target_ref, cn.scope_kind,
           ${clientEnding ? sql`coalesce(cn.scope_ref, CASE WHEN n.target_kind = 'client' THEN (SELECT c.slug FROM public.clients c WHERE c.id::text = split_part(n.target_ref, ':', 2)) END)` : sql`cn.scope_ref`} AS scope_ref
      FROM public.codex_notifications n
      LEFT JOIN public.codex_notes cn ON n.target_kind = 'note' AND cn.id::text = n.target_ref AND cn.deleted_at IS NULL
      LEFT JOIN public.team_members tm ON lower(tm.email) = n.actor_email
     WHERE n.task_id IS NULL AND n.target_kind IS NOT NULL AND (n.target_kind IN ('thread', 'brief') OR cn.id IS NOT NULL ${workStatus ? sql`OR n.target_kind = 'work_status'` : sql``} ${clientEnding ? sql`OR n.target_kind = 'client'` : sql``}) AND ${where}`
}

/** The viewer's bell: newest first, the unread count and their digest switch. */
export async function listBell(viewerEmail: string, limit = BELL_LIMIT_DEFAULT, database: Db = db): Promise<BellPayload> {
  const take = Math.min(Math.max(1, Math.trunc(limit) || BELL_LIMIT_DEFAULT), BELL_LIMIT_MAX)
  const viewer = await bellPerson(database, viewerEmail)
  const identity = await loadAccessIdentity(database)
  const targets = await isMarkerApplied(NOTES_MARKER, database)
  const workStatus = targets && (await isMarkerApplied(WORK_STATUS_MARKER, database))
  const clientEnding = targets && (await isMarkerApplied(CLIENT_ENDING_MARKER, database))
  const src = await noticeSource(sql`${viewer}`, identity, database)
  const mine = addressedTo(sql`n.recipient_email`, viewer, identity)
  const bellColumns = sql`n.id, n.kind, n.actor_email, tm.name AS actor_roster_name, n.created_at, n.created_at::text AS created_at_text, n.read_at::text AS read_at`
  const rows = executeRows(
    await database.execute(sql`
      SELECT b.id, b.kind, b.task_id, b.task_title, b.mba_number, b.version_number, b.actor_email, b.actor_roster_name, b.created_at_text AS created_at, b.read_at,
             b.target_kind, b.target_ref, b.scope_kind, b.scope_ref
        FROM (
          SELECT ${bellColumns}, n.task_id, ${src.cols},
                 NULL::text AS target_kind, NULL::text AS target_ref, NULL::text AS scope_kind, NULL::text AS scope_ref
            FROM ${src.fromWhere}
             AND ${mine}
          ${targets ? sql`UNION ALL ${targetRowsSql(bellColumns, mine, workStatus, clientEnding)}` : sql``}
        ) b
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT ${take}
    `)
  )
  const [unread] = executeRows(
    await database.execute(sql`
      SELECT (SELECT count(*)::int
                FROM ${src.fromWhere}
                 AND ${mine} AND n.read_at IS NULL)
           + ${targets ? sql`(SELECT count(*)::int FROM (${targetRowsSql(sql`n.id`, sql`${mine} AND n.read_at IS NULL`, workStatus, clientEnding)}) x)` : sql`0`} AS n
    `)
  )
  const prefs = await database
    .select({ prefs: codexNotificationPrefs.prefs })
    .from(codexNotificationPrefs)
    .where(sql`${codexNotificationPrefs.email} = ${viewer}`)
    .limit(1)
  return {
    items: rows.map(bellItem).filter((i): i is BellItem => i != null),
    unread: Number(unread?.n ?? 0),
    email_digest: digestEnabled(prefs[0]?.prefs),
  }
}

/** Mark the viewer's own notifications read: the ids given, or all. Returns how many changed. */
export async function markNotificationsRead(
  viewerEmail: string,
  target: { ids: readonly number[] } | { all: true },
  database: Db = db
): Promise<number> {
  if ("ids" in target && target.ids.length === 0) return 0
  const viewer = await bellPerson(database, viewerEmail)
  const identity = await loadAccessIdentity(database)
  const which =
    "ids" in target
      ? sql`AND id IN (${sql.join(
          target.ids.map((id) => sql`${id}::bigint`),
          sql`, `
        )})`
      : sql``
  const rows = executeRows(
    await database.execute(sql`
      UPDATE public.codex_notifications SET read_at = now()
       WHERE ${addressedTo(sql`recipient_email`, viewer, identity)} AND read_at IS NULL ${which}
      RETURNING id
    `)
  )
  return rows.length
}

/** The person's daily email switch (default on). */
export async function setEmailDigest(viewerEmail: string, on: boolean, database: Db = db): Promise<boolean> {
  const viewer = await bellPerson(database, viewerEmail)
  await database.execute(sql`
    INSERT INTO public.codex_notification_prefs (email, prefs)
    VALUES (${viewer}, jsonb_build_object('email_digest', ${on}::boolean))
    ON CONFLICT (email) DO UPDATE
      SET prefs = public.codex_notification_prefs.prefs || jsonb_build_object('email_digest', ${on}::boolean)
  `)
  return on
}

// ---------------------------------------------------------------------------
// Daily run: reminders, then the digest
// ---------------------------------------------------------------------------

export type ReminderResult = { due_tomorrow: number; overdue: number; tasks: number }

/**
 * Due tomorrow (due on the Melbourne day after today) and overdue (due in the
 * 7 days before today), for live tasks that are not done. Once per task and
 * person: due tomorrow once per day, overdue once per due date (keyed on the
 * task and the due date, so a moved due date is reminded again). Each task in
 * its own transaction through the one write path.
 */
export async function generateDueReminders(now: Date, database: Db = db): Promise<ReminderResult> {
  const d = reminderDates(now)
  const rows = executeRows(
    await database.execute(sql`
      SELECT id, due_on::text AS due_on FROM public.tasks
       WHERE deleted_at IS NULL AND status <> 'done' AND due_on IS NOT NULL
         AND (due_on = ${d.tomorrow}::date OR (due_on >= ${d.overdueFrom}::date AND due_on <= ${d.overdueTo}::date))
       ORDER BY id
    `)
  )
  const out: ReminderResult = { due_tomorrow: 0, overdue: 0, tasks: rows.length }
  for (const r of rows) {
    const id = Number(r.id)
    const dueOn = String(r.due_on)
    const kind = dueOn === d.tomorrow ? "due_tomorrow" : "overdue"
    const written = await database.transaction(async (tx) => {
      const task = await loadTaskFacts(tx, id)
      if (!task) return 0
      return writeNotifications(
        tx,
        { kind, taskId: id, actor: null },
        kind === "due_tomorrow" ? { task, onceSinceMelbourneDate: d.today } : { task, oncePerDueOn: dueOn }
      )
    })
    out[kind] += written
  }
  return out
}

export type DigestSender = (args: { to: string; subject: string; html: string; digest: DigestEmail }) => Promise<void>

export type DigestResult = { people: number; sent: number; failed: number; quiet: number; off: number; notifications: number }

/**
 * The rows a digest would carry, grouped per person (no sending). Unread,
 * never digested, last 7 days, still visible, and only to people still
 * active on the roster (someone who left gets no email). The upper bound is the later of
 * `now` and the database clock, so rows written earlier in the same run (the
 * reminders, stamped by the database a moment after the route read its clock)
 * go in this digest, and a `?now=` run still sees them.
 */
export async function loadDigestBatch(now: Date, database: Db = db): Promise<{ digests: DigestEmail[]; prefs: Map<string, PrefRow> }> {
  const since = new Date(now.getTime() - DIGEST_LOOKBACK_DAYS * 86_400_000).toISOString()
  const identity = await loadAccessIdentity(database)
  const targets = await isMarkerApplied(NOTES_MARKER, database)
  const src = await noticeSource(sql`n.recipient_email`, identity, database)
  const waiting = sql`n.read_at IS NULL AND n.email_digest_at IS NULL
         AND n.created_at <= greatest(${now.toISOString()}::timestamptz, now()) AND n.created_at >= ${since}::timestamptz
         AND EXISTS (SELECT 1 FROM public.team_members r WHERE lower(r.email) = n.recipient_email AND r.active IS NOT FALSE)`
  const digestColumns = sql`n.id, n.recipient_email, n.kind, n.actor_email, tm.name AS actor_roster_name, n.created_at, n.created_at::text AS created_at_text`
  const rows = executeRows(
    await database.execute(sql`
      SELECT d.id, d.recipient_email, d.kind, d.task_id, d.task_title, d.mba_number, d.version_number, d.actor_email, d.actor_roster_name, d.created_at_text AS created_at,
             d.target_kind, d.target_ref, d.scope_kind, d.scope_ref
        FROM (
          SELECT ${digestColumns}, n.task_id, ${src.cols},
                 NULL::text AS target_kind, NULL::text AS target_ref, NULL::text AS scope_kind, NULL::text AS scope_ref
            FROM ${src.fromWhere}
             AND ${waiting}
          ${targets ? sql`UNION ALL ${targetRowsSql(digestColumns, waiting)}` : sql``}
        ) d
       ORDER BY d.recipient_email, d.created_at, d.id
       LIMIT ${DIGEST_ROWS_MAX}
    `)
  )
  const digestRows: DigestRow[] = []
  for (const r of rows) {
    if (!isNotificationKind(r.kind)) continue
    const path = rowPath(r)
    if (path === null) continue
    digestRows.push({
      id: Number(r.id),
      recipient_email: String(r.recipient_email),
      kind: r.kind,
      task_id: r.task_id == null ? null : Number(r.task_id),
      task_title: String(r.task_title ?? ""),
      mba_number: r.mba_number == null ? null : String(r.mba_number),
      version_number: r.version_number == null ? null : Number(r.version_number),
      actor_name: actorName(r.actor_email, r.actor_roster_name),
      created_at: String(r.created_at ?? ""),
      ...(path ? { path } : {}),
    })
  }
  const digests = groupDigest(digestRows)
  const prefs = await loadPrefs(
    database,
    digests.map((x) => x.email)
  )
  return { digests, prefs }
}

export type PrefRow = { prefs: unknown; quiet_start: string | null; quiet_end: string | null }

async function loadPrefs(database: Db, emails: readonly string[]): Promise<Map<string, PrefRow>> {
  const out = new Map<string, PrefRow>()
  if (emails.length === 0) return out
  const rows = executeRows(
    await database.execute(sql`
      SELECT email, prefs, quiet_start::text AS quiet_start, quiet_end::text AS quiet_end
        FROM public.codex_notification_prefs
       WHERE email IN (${sql.join(
         emails.map((e) => sql`${e}`),
         sql`, `
       )})
    `)
  )
  for (const r of rows) {
    out.set(normaliseEmail(String(r.email)), {
      prefs: r.prefs,
      quiet_start: r.quiet_start == null ? null : String(r.quiet_start),
      quiet_end: r.quiet_end == null ? null : String(r.quiet_end),
    })
  }
  return out
}

/**
 * One email per person with notifications waiting: digest off or in their
 * quiet hours, skipped (left for later); sent, the rows get
 * `email_digest_at`; a failed send leaves them for the next run.
 */
export async function runDigest(now: Date, send: DigestSender, buildHtml: (d: DigestEmail) => string, database: Db = db): Promise<DigestResult> {
  const { digests, prefs } = await loadDigestBatch(now, database)
  const out: DigestResult = { people: digests.length, sent: 0, failed: 0, quiet: 0, off: 0, notifications: 0 }
  for (const d of digests) {
    const pref = prefs.get(d.email)
    if (!digestEnabled(pref?.prefs)) {
      out.off += 1
      continue
    }
    if (isQuietHours(now, pref?.quiet_start, pref?.quiet_end)) {
      out.quiet += 1
      continue
    }
    try {
      await send({ to: d.email, subject: digestSubject(d), html: buildHtml(d), digest: d })
    } catch (err) {
      out.failed += 1
      console.error("[codex-digest] send failed", { to: d.email, error: err instanceof Error ? err.message : String(err) })
      continue
    }
    await database.execute(sql`
      UPDATE public.codex_notifications SET email_digest_at = ${now.toISOString()}::timestamptz
       WHERE email_digest_at IS NULL AND id IN (${sql.join(
         d.notificationIds.map((id) => sql`${id}::bigint`),
         sql`, `
       )})
    `)
    out.sent += 1
    out.notifications += d.notificationIds.length
  }
  return out
}

export type DailyRunResult = { reminders: ReminderResult; digest: DigestResult }

/**
 * The daily run, in order: the due tomorrow and overdue reminders first, then
 * the digest, so the reminders written now go out in this morning's email
 * (not the next one). One clock (`now`) for both.
 */
export async function runDailyNotifications(
  now: Date,
  send: DigestSender,
  buildHtml: (d: DigestEmail) => string,
  database: Db = db
): Promise<DailyRunResult> {
  const reminders = await generateDueReminders(now, database)
  const digest = await runDigest(now, send, buildHtml, database)
  return { reminders, digest }
}
