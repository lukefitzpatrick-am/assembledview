/**
 * Codex phase 3 (P3-4, switch `codex_notes`, migration 0129): the one
 * discussion thread per client and per MBA. The scope is the thread; there is
 * no thread table.
 *
 * - Messages are markdown with @mentions parsed here (never from the body).
 *   An @ token naming an existing MBA is left as text (the thread is already
 *   on its client or MBA).
 * - Only the author edits or deletes (soft) a message; the change is kept in
 *   `codex_activity` (entity_type 'thread_message', before and after).
 * - Followers (`codex_thread_followers`): posting or being mentioned follows
 *   the thread; Follow and Unfollow set it by hand. A person who unfollowed
 *   comes back only by posting, being mentioned or following again.
 * - With `notify`, the people mentioned hear `mentioned` and the other
 *   followers `commented`; never the author or someone off the roster.
 *   Bell rows carry target_kind 'thread' and target_ref `<kind>:<ref>`.
 * Threads are visible to every Codex user.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { readStoredMentions, resolveCommentMentions, type CommentMention, type UnresolvedMention } from "@/lib/codex/mentions"
import { newlyMentioned, type CodexScope } from "@/lib/codex/notes"
import { appendActivity, type DbExecutor } from "@/lib/codex/repo"
import type { RosterPerson } from "@/lib/codex/rosterResolve"
import { nameFor, rosterNameMap, scopeExists, writeTargetNotifications } from "@/lib/codex/scopeRepo"
import { normaliseEmail } from "@/lib/email/address"

export type ThreadMessage = {
  id: number
  body: string | null
  mentions: CommentMention[]
  author_email: string
  author_name: string | null
  created_at: string
  edited_at: string | null
  deleted: boolean
}

export type ThreadView = { messages: ThreadMessage[]; following: boolean; followers: number; has_more: boolean }

export type ThreadFailure = { ok: false; reason: "scope_not_found" | "not_found" | "forbidden"; message: string }

type MentionOpts = { roster: readonly RosterPerson[]; aliases: boolean; notify: boolean }

const PAGE = 50

/** The bell's reference for a thread. */
function threadTargetRef(scope: CodexScope): string {
  return `${scope.kind}:${scope.ref}`
}

function messageFromRow(r: Record<string, unknown>, names: ReadonlyMap<string, string>): ThreadMessage {
  const deleted = r.deleted_at != null
  return {
    id: Number(r.id),
    body: deleted ? null : String(r.body),
    mentions: deleted ? [] : readStoredMentions(r.mentions),
    author_email: String(r.author_email),
    author_name: (r.author_name as string | null) || nameFor(names, r.author_email as string),
    created_at: String(r.created_at),
    edited_at: (r.edited_at as string | null) ?? null,
    deleted,
  }
}

const MESSAGE_COLUMNS = sql`id, scope_kind, scope_ref, body, mentions, author_email, author_name, created_at::text AS created_at, edited_at::text AS edited_at, deleted_at`

/** Newest 50 messages (or the 50 before `beforeId`), returned oldest first, with the viewer's follow state. */
export async function readThread(scope: CodexScope, viewerRaw: string, opts: { beforeId?: number } = {}, database: Db = db): Promise<ThreadView> {
  const viewer = normaliseEmail(viewerRaw)
  const rows = executeRows(
    await database.execute(sql`
      SELECT ${MESSAGE_COLUMNS} FROM public.codex_thread_messages
      WHERE scope_kind = ${scope.kind} AND scope_ref = ${scope.ref} ${opts.beforeId ? sql`AND id < ${opts.beforeId}::bigint` : sql``}
      ORDER BY id DESC LIMIT ${PAGE + 1}`),
  )
  const followers = executeRows(
    await database.execute(sql`
      SELECT email FROM public.codex_thread_followers
      WHERE scope_kind = ${scope.kind} AND scope_ref = ${scope.ref} AND reason <> 'unfollowed'`),
  ).map((r) => String(r.email))
  const names = await rosterNameMap(database)
  return {
    messages: rows.slice(0, PAGE).reverse().map((r) => messageFromRow(r, names)),
    following: followers.includes(viewer),
    followers: followers.length,
    has_more: rows.length > PAGE,
  }
}

/** Sets a follow row. `posted` and `mentioned` never override a manual follow and do bring back someone who unfollowed. */
async function follow(tx: DbExecutor, scope: CodexScope, email: string, reason: "manual" | "posted" | "mentioned" | "unfollowed"): Promise<void> {
  const e = normaliseEmail(email)
  if (!e) return
  if (reason === "manual" || reason === "unfollowed") {
    await tx.execute(sql`
      INSERT INTO public.codex_thread_followers (scope_kind, scope_ref, email, reason) VALUES (${scope.kind}, ${scope.ref}, ${e}, ${reason})
      ON CONFLICT ON CONSTRAINT codex_thread_followers_pkey DO UPDATE SET reason = EXCLUDED.reason`)
    return
  }
  await tx.execute(sql`
    INSERT INTO public.codex_thread_followers (scope_kind, scope_ref, email, reason) VALUES (${scope.kind}, ${scope.ref}, ${e}, ${reason})
    ON CONFLICT ON CONSTRAINT codex_thread_followers_pkey DO UPDATE SET reason = EXCLUDED.reason
    WHERE codex_thread_followers.reason = 'unfollowed'`)
}

async function tellAbout(tx: DbExecutor, scope: CodexScope, actor: string, mentioned: readonly string[], everyoneElse: boolean): Promise<void> {
  const targetRef = threadTargetRef(scope)
  await writeTargetNotifications(tx, { kind: "mentioned", targetKind: "thread", targetRef, actor, recipients: mentioned })
  if (!everyoneElse) return
  const followers = executeRows(
    await tx.execute(sql`
      SELECT email FROM public.codex_thread_followers
      WHERE scope_kind = ${scope.kind} AND scope_ref = ${scope.ref} AND reason <> 'unfollowed'`),
  ).map((r) => String(r.email))
  const told = new Set(mentioned)
  await writeTargetNotifications(tx, { kind: "commented", targetKind: "thread", targetRef, actor, recipients: followers.filter((f) => !told.has(f)) })
}

export type PostMessageResult = { ok: true; message: ThreadMessage; unresolved: UnresolvedMention[] } | ThreadFailure

export async function postMessage(
  scope: CodexScope,
  input: { body: string; actor: string; authorName: string | null } & MentionOpts,
  database: Db = db,
): Promise<PostMessageResult> {
  const actor = normaliseEmail(input.actor)
  return database.transaction(async (tx): Promise<PostMessageResult> => {
    if (!(await scopeExists(tx, scope))) return { ok: false, reason: "scope_not_found", message: scope.kind === "mba" ? "That MBA was not found." : "That client was not found." }
    const { mentions, unresolved } = resolveCommentMentions(input.body, input.roster, { aliases: input.aliases })
    const [row] = executeRows(
      await tx.execute(sql`
        INSERT INTO public.codex_thread_messages (scope_kind, scope_ref, body, mentions, author_email, author_name)
        VALUES (${scope.kind}, ${scope.ref}, ${input.body}, ${JSON.stringify(mentions)}::jsonb, ${actor}, ${input.authorName})
        RETURNING ${MESSAGE_COLUMNS}`),
    )
    const message = messageFromRow(row ?? {}, await rosterNameMap(tx))
    await appendActivity(tx, { entityType: "thread_message", entityId: message.id, actorEmail: actor, action: "create", after: { scope } })
    await follow(tx, scope, actor, "posted")
    for (const m of mentions) await follow(tx, scope, m.email, "mentioned")
    if (input.notify) await tellAbout(tx, scope, actor, mentions.map((m) => m.email), true)
    return { ok: true, message, unresolved }
  })
}

async function ownMessage(tx: DbExecutor, id: number, actor: string): Promise<{ row: Record<string, unknown> } | ThreadFailure> {
  const [row] = executeRows(await tx.execute(sql`SELECT ${MESSAGE_COLUMNS} FROM public.codex_thread_messages WHERE id = ${id}::bigint FOR UPDATE`))
  if (!row || row.deleted_at != null) return { ok: false, reason: "not_found", message: "That message was not found." }
  if (normaliseEmail(String(row.author_email)) !== actor) return { ok: false, reason: "forbidden", message: "Only the person who wrote a message can change it." }
  return { row }
}

export type EditMessageResult = { ok: true; message: ThreadMessage; unresolved: UnresolvedMention[] } | ThreadFailure

/** The author changes their message; people newly mentioned are told. */
export async function editMessage(id: number, input: { body: string; actor: string } & MentionOpts, database: Db = db): Promise<EditMessageResult> {
  const actor = normaliseEmail(input.actor)
  return database.transaction(async (tx): Promise<EditMessageResult> => {
    const own = await ownMessage(tx, id, actor)
    if ("ok" in own) return own
    const scope = { kind: own.row.scope_kind as "client" | "mba", ref: String(own.row.scope_ref) }
    const { mentions, unresolved } = resolveCommentMentions(input.body, input.roster, { aliases: input.aliases })
    const [row] = executeRows(
      await tx.execute(sql`
        UPDATE public.codex_thread_messages SET body = ${input.body}, mentions = ${JSON.stringify(mentions)}::jsonb, edited_at = now()
        WHERE id = ${id}::bigint RETURNING ${MESSAGE_COLUMNS}`),
    )
    await appendActivity(tx, { entityType: "thread_message", entityId: id, actorEmail: actor, action: "edit", before: { body: own.row.body }, after: { body: input.body } })
    const told = newlyMentioned(readStoredMentions(own.row.mentions).map((m) => m.email), mentions.map((m) => m.email))
    for (const email of told) await follow(tx, scope, email, "mentioned")
    if (input.notify && told.length > 0) await tellAbout(tx, scope, actor, told, false)
    return { ok: true, message: messageFromRow(row ?? {}, await rosterNameMap(tx)), unresolved }
  })
}

/** The author removes their message (kept, hidden, in the activity log). */
export async function deleteMessage(id: number, actorRaw: string, database: Db = db): Promise<{ ok: true } | ThreadFailure> {
  const actor = normaliseEmail(actorRaw)
  return database.transaction(async (tx): Promise<{ ok: true } | ThreadFailure> => {
    const own = await ownMessage(tx, id, actor)
    if ("ok" in own) return own
    await tx.execute(sql`UPDATE public.codex_thread_messages SET deleted_at = now() WHERE id = ${id}::bigint`)
    await appendActivity(tx, { entityType: "thread_message", entityId: id, actorEmail: actor, action: "delete", before: { body: own.row.body } })
    return { ok: true }
  })
}

/** Follow (`true`) or unfollow (`false`) a thread. */
export async function setThreadFollow(scope: CodexScope, actorRaw: string, on: boolean, database: Db = db): Promise<{ ok: true; following: boolean } | ThreadFailure> {
  const actor = normaliseEmail(actorRaw)
  return database.transaction(async (tx): Promise<{ ok: true; following: boolean } | ThreadFailure> => {
    if (!(await scopeExists(tx, scope))) return { ok: false, reason: "scope_not_found", message: scope.kind === "mba" ? "That MBA was not found." : "That client was not found." }
    await follow(tx, scope, actor, on ? "manual" : "unfollowed")
    return { ok: true, following: on }
  })
}
