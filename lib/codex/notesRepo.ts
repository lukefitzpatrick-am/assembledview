/**
 * Codex phase 3 (P3-1, switch `codex_notes`, migration 0129): the notes
 * store. A note belongs to one client or MBA; its body lives in
 * `codex_note_versions`, one row per save, never changed (a trigger refuses).
 *
 * - One editor at a time: `lockNote` takes or renews a 2-minute lock, or
 *   releases it. A save needs the lock (or a lapsed one nobody else took) and
 *   the version it was based on: a save from a stale version is refused with
 *   who saved the newer one.
 * - Restoring an old version is a save of its text (a new version).
 * - @mentions of people in a save notify only people not mentioned in the
 *   previous version; an @ token that names an existing MBA links the note to
 *   it (`codex_links`, from_kind 'note'). Comments reuse the task comment
 *   rules (mentions parsed here, never from the body) and tell the owner and
 *   the people mentioned.
 * - Soft delete by the owner or an admin. Every write appends `codex_activity`
 *   (entity_type 'note' or 'note_comment') in the same transaction.
 * Notes are visible to every Codex user (there are no private notes).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { db, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { readStoredMentions, resolveCommentMentions, type CommentMention, type UnresolvedMention } from "@/lib/codex/mentions"
import { activeLockHolder, canTakeLock, newlyMentioned, NOTE_LOCK_MS, type CodexScope } from "@/lib/codex/notes"
import { appendActivity, type DbExecutor } from "@/lib/codex/repo"
import type { RosterPerson } from "@/lib/codex/rosterResolve"
import { existingMbas, nameFor, rosterNameMap, scopeExists, writeTargetNotifications } from "@/lib/codex/scopeRepo"
import { normaliseEmail } from "@/lib/email/address"

export type NoteSummary = {
  id: number
  scope_kind: "client" | "mba"
  scope_ref: string
  title: string
  owner_email: string
  owner_name: string | null
  current_version: number
  updated_at: string
  /** Who is editing it now, if anyone. */
  editing_email: string | null
  editing_name: string | null
}

type NoteVersionSummary = { version: number; title: string; saved_by_email: string; saved_by_name: string | null; saved_at: string }

export type NoteDetail = NoteSummary & {
  /** The version shown (the current one unless another was asked for). */
  version: number
  body: string
  versions: NoteVersionSummary[]
  /** MBAs the note links to (from @ tokens). */
  mbas: string[]
}

export type NoteComment = { id: number; note_id: number; body: string; author_email: string; author_name: string | null; created_at: string; mentions: CommentMention[] }

export type NoteFailure = { ok: false; reason: "not_found" | "scope_not_found" | "locked" | "stale" | "forbidden"; message: string; holder_name?: string | null }

const NOT_FOUND: NoteFailure = { ok: false, reason: "not_found", message: "That note was not found." }
const NOTES_LIST_MAX = 100
const COMMENTS_MAX = 200

type NoteRow = Record<string, unknown>

function summaryFromRow(r: NoteRow, names: ReadonlyMap<string, string>, nowMs: number): NoteSummary {
  const editing = activeLockHolder({ email: (r.lock_email as string | null) ?? null, until: (r.lock_until as string | null) ?? null }, nowMs)
  return {
    id: Number(r.id),
    scope_kind: r.scope_kind as "client" | "mba",
    scope_ref: String(r.scope_ref),
    title: String(r.title),
    owner_email: String(r.owner_email),
    owner_name: nameFor(names, r.owner_email as string),
    current_version: Number(r.current_version),
    updated_at: String(r.updated_at),
    editing_email: editing,
    editing_name: nameFor(names, editing),
  }
}

const NOTE_COLUMNS = sql`n.id, n.scope_kind, n.scope_ref, n.title, n.owner_email, n.current_version, n.updated_at::text AS updated_at, n.lock_email, n.lock_until::text AS lock_until`

async function loadLiveNote(database: DbExecutor, id: number, lock = false): Promise<NoteRow | null> {
  const [row] = executeRows(
    await database.execute(sql`SELECT ${NOTE_COLUMNS} FROM public.codex_notes n WHERE n.id = ${id}::bigint AND n.deleted_at IS NULL ${lock ? sql`FOR UPDATE` : sql``}`),
  )
  return row ?? null
}

export async function listNotes(scope: CodexScope, database: Db = db, nowMs = Date.now()): Promise<NoteSummary[]> {
  const rows = executeRows(
    await database.execute(sql`
      SELECT ${NOTE_COLUMNS} FROM public.codex_notes n
      WHERE n.scope_kind = ${scope.kind} AND n.scope_ref = ${scope.ref} AND n.deleted_at IS NULL
      ORDER BY n.updated_at DESC, n.id DESC LIMIT ${NOTES_LIST_MAX}`),
  )
  const names = await rosterNameMap(database)
  return rows.map((r) => summaryFromRow(r, names, nowMs))
}

/** The note with one version's text (the current one by default) and its history. */
export async function getNote(id: number, opts: { version?: number } = {}, database: Db = db, nowMs = Date.now()): Promise<{ ok: true; note: NoteDetail } | NoteFailure> {
  const note = await loadLiveNote(database, id)
  if (!note) return NOT_FOUND
  const want = opts.version ?? Number(note.current_version)
  const versions = executeRows(
    await database.execute(sql`
      SELECT version, title, saved_by_email, saved_at::text AS saved_at FROM public.codex_note_versions
      WHERE note_id = ${id}::bigint ORDER BY version DESC`),
  )
  const [body] = executeRows(
    await database.execute(sql`SELECT version, title, body FROM public.codex_note_versions WHERE note_id = ${id}::bigint AND version = ${want}`),
  )
  if (!body) return { ok: false, reason: "not_found", message: "That version was not found." }
  const mbas = executeRows(
    await database.execute(sql`
      SELECT to_ref FROM public.codex_links WHERE from_kind = 'note' AND from_id = ${id}::bigint AND to_kind = 'mba' ORDER BY to_ref`),
  ).map((r) => String(r.to_ref))
  const names = await rosterNameMap(database)
  return {
    ok: true,
    note: {
      ...summaryFromRow(note, names, nowMs),
      // The title saved with the version shown, so an older version (and restoring it) keeps its own title.
      title: String(body.title),
      version: Number(body.version),
      body: String(body.body),
      versions: versions.map((v) => ({
        version: Number(v.version),
        title: String(v.title),
        saved_by_email: String(v.saved_by_email),
        saved_by_name: nameFor(names, v.saved_by_email as string),
        saved_at: String(v.saved_at),
      })),
      mbas,
    },
  }
}

type MentionOpts = { roster: readonly RosterPerson[]; aliases: boolean; notify: boolean }

/** People mentioned in a body (aliases per the switch); notes have no private scope. */
function peopleIn(body: string, opts: Pick<MentionOpts, "roster" | "aliases">): { mentions: CommentMention[]; unresolved: UnresolvedMention[] } {
  return resolveCommentMentions(body, opts.roster, { aliases: opts.aliases })
}

/** Links the note to each MBA an unresolved @ token names. Returns the MBAs linked. */
async function linkMbas(tx: DbExecutor, noteId: number, unresolved: readonly UnresolvedMention[], actor: string): Promise<string[]> {
  const mbas = await existingMbas(tx, unresolved.filter((u) => u.reason === "unknown").map((u) => u.token.replace(/^@/, "")))
  for (const mba of mbas) {
    await tx.execute(sql`
      INSERT INTO public.codex_links (from_kind, from_id, to_kind, to_ref, created_by_email)
      VALUES ('note', ${noteId}::bigint, 'mba', ${mba}, ${actor})
      ON CONFLICT ON CONSTRAINT codex_links_pair_unique DO NOTHING`)
  }
  return mbas
}

function stillUnresolved(unresolved: readonly UnresolvedMention[], linked: readonly string[]): UnresolvedMention[] {
  const mbas = new Set(linked.map((m) => m.toLowerCase()))
  return unresolved.filter((u) => !mbas.has(u.token.replace(/^@/, "").toLowerCase()))
}

export type CreateNoteResult = { ok: true; note: NoteSummary; unresolved: UnresolvedMention[] } | NoteFailure

/** A new note on `scope`, owned by the actor, as version 1. */
export async function createNote(
  scope: CodexScope,
  input: { title: string; body: string; actor: string } & MentionOpts,
  database: Db = db,
  nowMs = Date.now(),
): Promise<CreateNoteResult> {
  const actor = normaliseEmail(input.actor)
  return database.transaction(async (tx): Promise<CreateNoteResult> => {
    if (!(await scopeExists(tx, scope))) return { ok: false, reason: "scope_not_found", message: scope.kind === "mba" ? "That MBA was not found." : "That client was not found." }
    const [row] = executeRows(
      await tx.execute(sql`
        INSERT INTO public.codex_notes (scope_kind, scope_ref, title, owner_email)
        VALUES (${scope.kind}, ${scope.ref}, ${input.title}, ${actor})
        RETURNING id, scope_kind, scope_ref, title, owner_email, current_version, updated_at::text AS updated_at, lock_email, lock_until::text AS lock_until`),
    )
    const id = Number(row?.id)
    await tx.execute(sql`
      INSERT INTO public.codex_note_versions (note_id, version, title, body, saved_by_email)
      VALUES (${id}::bigint, 1, ${input.title}, ${input.body}, ${actor})`)
    const { mentions, unresolved } = peopleIn(input.body, input)
    const linked = await linkMbas(tx, id, unresolved, actor)
    await appendActivity(tx, { entityType: "note", entityId: id, actorEmail: actor, action: "create", after: { scope, title: input.title, version: 1 } })
    if (input.notify && mentions.length > 0) {
      await writeTargetNotifications(tx, { kind: "mentioned", targetKind: "note", targetRef: String(id), actor, recipients: mentions.map((m) => m.email) })
    }
    return { ok: true, note: summaryFromRow(row ?? {}, await rosterNameMap(tx), nowMs), unresolved: stillUnresolved(unresolved, linked) }
  })
}

export type LockResult = { ok: true; editing_email: string | null; lock_until: string | null } | NoteFailure

/** Take or renew (`take`) or let go (`release`) of the one-editor lock. */
export async function lockNote(id: number, actorRaw: string, action: "take" | "release", database: Db = db, nowMs = Date.now()): Promise<LockResult> {
  const actor = normaliseEmail(actorRaw)
  return database.transaction(async (tx): Promise<LockResult> => {
    const note = await loadLiveNote(tx, id, true)
    if (!note) return NOT_FOUND
    const lock = { email: (note.lock_email as string | null) ?? null, until: (note.lock_until as string | null) ?? null }
    if (action === "release") {
      if (activeLockHolder(lock, nowMs) === actor || lock.email === actor) {
        await tx.execute(sql`UPDATE public.codex_notes SET lock_email = NULL, lock_until = NULL WHERE id = ${id}::bigint`)
      }
      return { ok: true, editing_email: null, lock_until: null }
    }
    if (!canTakeLock(lock, actor, nowMs)) {
      const names = await rosterNameMap(tx)
      const holder = nameFor(names, activeLockHolder(lock, nowMs))
      return { ok: false, reason: "locked", message: `${holder ?? "Someone"} is editing this note.`, holder_name: holder }
    }
    const until = new Date(nowMs + NOTE_LOCK_MS).toISOString()
    await tx.execute(sql`UPDATE public.codex_notes SET lock_email = ${actor}, lock_until = ${until}::timestamptz WHERE id = ${id}::bigint`)
    return { ok: true, editing_email: actor, lock_until: until }
  })
}

export type SaveNoteResult = { ok: true; note: NoteSummary; version: number; unresolved: UnresolvedMention[]; mbas: string[] } | NoteFailure

/**
 * Saves a new version. Refused when someone else holds the lock, or when
 * `baseVersion` is not the current version (someone saved since). The save
 * keeps the lock for another 2 minutes.
 */
export async function saveNote(
  id: number,
  input: { title: string; body: string; baseVersion: number; actor: string } & MentionOpts,
  database: Db = db,
  nowMs = Date.now(),
): Promise<SaveNoteResult> {
  const actor = normaliseEmail(input.actor)
  return database.transaction(async (tx): Promise<SaveNoteResult> => {
    const note = await loadLiveNote(tx, id, true)
    if (!note) return NOT_FOUND
    const names = await rosterNameMap(tx)
    const lock = { email: (note.lock_email as string | null) ?? null, until: (note.lock_until as string | null) ?? null }
    if (!canTakeLock(lock, actor, nowMs)) {
      const holder = nameFor(names, activeLockHolder(lock, nowMs))
      return { ok: false, reason: "locked", message: `${holder ?? "Someone"} is editing this note.`, holder_name: holder }
    }
    const current = Number(note.current_version)
    const [previous] = executeRows(
      await tx.execute(sql`SELECT body, saved_by_email FROM public.codex_note_versions WHERE note_id = ${id}::bigint AND version = ${current}`),
    )
    if (input.baseVersion !== current) {
      const who = nameFor(names, previous?.saved_by_email as string) ?? "someone"
      return { ok: false, reason: "stale", message: `Reload to see ${who}'s changes.`, holder_name: who }
    }
    const version = current + 1
    const until = new Date(nowMs + NOTE_LOCK_MS).toISOString()
    await tx.execute(sql`
      INSERT INTO public.codex_note_versions (note_id, version, title, body, saved_by_email)
      VALUES (${id}::bigint, ${version}, ${input.title}, ${input.body}, ${actor})`)
    const [row] = executeRows(
      await tx.execute(sql`
        UPDATE public.codex_notes SET title = ${input.title}, current_version = ${version}, updated_at = now(),
          lock_email = ${actor}, lock_until = ${until}::timestamptz
        WHERE id = ${id}::bigint
        RETURNING id, scope_kind, scope_ref, title, owner_email, current_version, updated_at::text AS updated_at, lock_email, lock_until::text AS lock_until`),
    )
    const { mentions, unresolved } = peopleIn(input.body, input)
    const before = peopleIn(String(previous?.body ?? ""), input).mentions.map((m) => m.email)
    const linked = await linkMbas(tx, id, unresolved, actor)
    await appendActivity(tx, { entityType: "note", entityId: id, actorEmail: actor, action: "save", before: { version: current }, after: { version, title: input.title } })
    const told = newlyMentioned(before, mentions.map((m) => m.email))
    if (input.notify && told.length > 0) {
      await writeTargetNotifications(tx, { kind: "mentioned", targetKind: "note", targetRef: String(id), actor, recipients: told })
    }
    const mbas = executeRows(
      await tx.execute(sql`SELECT to_ref FROM public.codex_links WHERE from_kind = 'note' AND from_id = ${id}::bigint AND to_kind = 'mba' ORDER BY to_ref`),
    ).map((r) => String(r.to_ref))
    return { ok: true, note: summaryFromRow(row ?? {}, names, nowMs), version, unresolved: stillUnresolved(unresolved, linked), mbas }
  })
}

/** Soft delete, by the owner or an admin. */
export async function deleteNote(id: number, actorRaw: string, isAdmin: boolean, database: Db = db): Promise<{ ok: true } | NoteFailure> {
  const actor = normaliseEmail(actorRaw)
  return database.transaction(async (tx): Promise<{ ok: true } | NoteFailure> => {
    const note = await loadLiveNote(tx, id, true)
    if (!note) return NOT_FOUND
    if (!isAdmin && normaliseEmail(String(note.owner_email)) !== actor) {
      return { ok: false, reason: "forbidden", message: "Only the note's owner or an admin can delete it." }
    }
    await tx.execute(sql`UPDATE public.codex_notes SET deleted_at = now(), lock_email = NULL, lock_until = NULL WHERE id = ${id}::bigint`)
    await appendActivity(tx, { entityType: "note", entityId: id, actorEmail: actor, action: "delete", before: { title: note.title } })
    return { ok: true }
  })
}

function commentFromRow(r: NoteRow): NoteComment {
  return {
    id: Number(r.id),
    note_id: Number(r.note_id),
    body: String(r.body),
    author_email: String(r.author_email),
    author_name: (r.author_name as string | null) ?? null,
    created_at: String(r.created_at),
    mentions: readStoredMentions(r.mentions),
  }
}

export async function listNoteComments(noteId: number, database: Db = db): Promise<{ ok: true; items: NoteComment[] } | NoteFailure> {
  if (!(await loadLiveNote(database, noteId))) return NOT_FOUND
  const rows = executeRows(
    await database.execute(sql`
      SELECT id, note_id, body, author_email, author_name, created_at::text AS created_at, mentions
      FROM public.codex_note_comments WHERE note_id = ${noteId}::bigint ORDER BY created_at, id LIMIT ${COMMENTS_MAX}`),
  )
  return { ok: true, items: rows.map(commentFromRow) }
}

export type CreateNoteCommentResult = { ok: true; comment: NoteComment; unresolved: UnresolvedMention[] } | NoteFailure

/** A comment on a note. The owner and the people mentioned are told (with `notify`). */
export async function createNoteComment(
  noteId: number,
  input: { body: string; actor: string; authorName: string | null } & MentionOpts,
  database: Db = db,
): Promise<CreateNoteCommentResult> {
  const actor = normaliseEmail(input.actor)
  return database.transaction(async (tx): Promise<CreateNoteCommentResult> => {
    const note = await loadLiveNote(tx, noteId)
    if (!note) return NOT_FOUND
    const { mentions, unresolved } = peopleIn(input.body, input)
    const [row] = executeRows(
      await tx.execute(sql`
        INSERT INTO public.codex_note_comments (note_id, body, author_email, author_name, mentions)
        VALUES (${noteId}::bigint, ${input.body}, ${actor}, ${input.authorName}, ${JSON.stringify(mentions)}::jsonb)
        RETURNING id, note_id, body, author_email, author_name, created_at::text AS created_at, mentions`),
    )
    const comment = commentFromRow(row ?? {})
    await appendActivity(tx, { entityType: "note_comment", entityId: comment.id, actorEmail: actor, action: "create", after: { note_id: noteId } })
    if (input.notify) {
      const mentioned = mentions.map((m) => m.email)
      await writeTargetNotifications(tx, { kind: "mentioned", targetKind: "note", targetRef: String(noteId), actor, recipients: mentioned })
      const owner = normaliseEmail(String(note.owner_email))
      if (!mentioned.includes(owner)) {
        await writeTargetNotifications(tx, { kind: "commented", targetKind: "note", targetRef: String(noteId), actor, recipients: [owner] })
      }
    }
    return { ok: true, comment, unresolved }
  })
}
