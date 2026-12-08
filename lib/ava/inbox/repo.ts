/**
 * Q88: the owner-only store for Ava's mail, Teams and calendar suggestions
 * (0137). Every read and write names the owner: no caller reads another
 * person's suggestions. Never stores message text.
 */
import "server-only"

import { and, desc, eq, lt, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"

import type { ExtractedSuggestion } from "./extract"

const SUGGESTION_TTL_DAYS = 14

export type InboxSuggestionRow = {
  id: number
  sourceKind: "mail" | "teams" | "calendar"
  sourceLink: string | null
  receivedAt: string | null
  kind: "action" | "reply" | "meeting"
  title: string
  note: string | null
  dueDate: string | null
  clientId: number | null
  status: "proposed" | "accepted" | "dismissed"
  createdTaskId: number | null
  decidedAt: string | null
}

const t = schema.avaInboxSuggestions

/** New suggestions only: a message already suggested (any status) is never suggested again. */
export async function saveSuggestions(
  ownerEmail: string,
  items: readonly (ExtractedSuggestion & { clientId: number | null })[],
): Promise<number> {
  if (items.length === 0) return 0
  const inserted = await getDb()
    .insert(t)
    .values(
      items.map((s) => ({
        ownerEmail,
        sourceKind: s.source.kind,
        sourceRef: s.source.ref.slice(0, 512),
        sourceLink: s.source.link,
        receivedAt: s.source.receivedAt && !Number.isNaN(Date.parse(s.source.receivedAt)) ? new Date(s.source.receivedAt).toISOString() : null,
        kind: s.kind,
        title: s.title.slice(0, 200),
        note: s.note?.slice(0, 300) ?? null,
        dueDate: s.dueDate,
        clientId: s.clientId,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: t.id })
  return inserted.length
}

/** Refs already stored for the owner, so the extraction reads only new messages. */
export async function knownRefs(ownerEmail: string): Promise<Set<string>> {
  const rows = await getDb().select({ kind: t.sourceKind, ref: t.sourceRef }).from(t).where(eq(t.ownerEmail, ownerEmail))
  return new Set(rows.map((r) => `${r.kind}:${r.ref}`))
}

/** Q106: unaccepted suggestions older than 14 days are deleted. */
export async function expireSuggestions(ownerEmail: string): Promise<void> {
  await getDb()
    .delete(t)
    .where(and(eq(t.ownerEmail, ownerEmail), eq(t.status, "proposed"), lt(t.createdAt, sql`now() - make_interval(days => ${SUGGESTION_TTL_DAYS})`)))
}

export async function listSuggestions(ownerEmail: string): Promise<InboxSuggestionRow[]> {
  const rows = await getDb()
    .select()
    .from(t)
    .where(and(eq(t.ownerEmail, ownerEmail), sql`(${t.status} = 'proposed' OR ${t.decidedAt} > now() - interval '7 days')`))
    .orderBy(desc(t.createdAt))
    .limit(200)
  return rows.map((r) => ({
    id: r.id,
    sourceKind: r.sourceKind as InboxSuggestionRow["sourceKind"],
    sourceLink: r.sourceLink,
    receivedAt: r.receivedAt,
    kind: r.kind as InboxSuggestionRow["kind"],
    title: r.title,
    note: r.note,
    dueDate: r.dueDate,
    clientId: r.clientId,
    status: r.status as InboxSuggestionRow["status"],
    createdTaskId: r.createdTaskId,
    decidedAt: r.decidedAt,
  }))
}

export async function getSuggestion(ownerEmail: string, id: number): Promise<InboxSuggestionRow | null> {
  return (await listSuggestions(ownerEmail)).find((s) => s.id === id) ?? null
}

/** Decides a proposed suggestion once; false when it was already decided (or isn't the owner's). */
export async function decideSuggestion(
  ownerEmail: string,
  id: number,
  patch: { status: "accepted" | "dismissed"; createdTaskId?: number | null },
): Promise<boolean> {
  const rows = await getDb()
    .update(t)
    .set({ status: patch.status, createdTaskId: patch.createdTaskId ?? null, decidedAt: sql`now()` })
    .where(and(eq(t.ownerEmail, ownerEmail), eq(t.id, id), eq(t.status, "proposed")))
    .returning({ id: t.id })
  return rows.length === 1
}

export async function lastScan(ownerEmail: string): Promise<{ scannedAt: string; lastError: string | null } | null> {
  const [row] = await getDb().select().from(schema.avaInboxScans).where(eq(schema.avaInboxScans.ownerEmail, ownerEmail)).limit(1)
  return row ? { scannedAt: row.scannedAt, lastError: row.lastError } : null
}

/** The earliest first reading by anyone (Q105's clock), or null. */
export async function firstReadAt(): Promise<string | null> {
  const [row] = await getDb().select({ at: sql<string | null>`min(${schema.avaInboxScans.firstScannedAt})::text` }).from(schema.avaInboxScans)
  return row?.at ?? null
}

/** `readSomething`: at least one source was read; the first such reading starts the Q105 clock and is never moved. */
export async function recordScan(ownerEmail: string, lastError: string | null, readSomething: boolean): Promise<void> {
  const error = lastError?.slice(0, 200) ?? null
  const first = readSomething ? sql`now()` : sql`NULL`
  await getDb()
    .insert(schema.avaInboxScans)
    .values({ ownerEmail, lastError: error, firstScannedAt: first })
    .onConflictDoUpdate({
      target: schema.avaInboxScans.ownerEmail,
      set: { scannedAt: sql`now()`, lastError: error, firstScannedAt: sql`COALESCE(${schema.avaInboxScans.firstScannedAt}, ${first})` },
    })
}

/** After an accept claimed the row: links the new task, or puts the suggestion back when no task was made. */
export async function finishAccept(ownerEmail: string, id: number, taskId: number | null): Promise<void> {
  await getDb()
    .update(t)
    .set(taskId == null ? { status: "proposed", decidedAt: null } : { createdTaskId: taskId })
    .where(and(eq(t.ownerEmail, ownerEmail), eq(t.id, id), eq(t.status, "accepted")))
}
