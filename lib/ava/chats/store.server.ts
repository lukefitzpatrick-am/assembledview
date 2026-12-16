/**
 * Saved Ava chats (0186, Q794-798): the owner-only store. Every read and
 * write names the owner (Auth0 sub): nobody reads another person's chats, and
 * there is no admin view. Nothing is read or written until marker
 * 0186_ava_chats exists. `tainted` is only ever set, never cleared.
 */
import "server-only"

import { and, desc, eq, lt, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"
import { shouldResetConversationOnRouteChange } from "@/lib/ava/conversationScope"

import { SAVED_CHAT_KEEP_DAYS, coerceSavedMessages, savedChatTitle, type SavedChatMessage } from "./transcript"

const t = schema.avaChats
// ISO 8601 with a T, so every browser parses it (Postgres text has a space and "+00").
const isoUpdatedAt = sql<string>`to_json(${t.updatedAt}) #>> '{}'`
export const AVA_CHATS_MARKER = "0186_ava_chats"

export type SavedChatSummary = {
  conversationId: string
  title: string
  route: string | null
  clientName: string | null
  mbaNumber: string | null
  tainted: boolean
  updatedAt: string
}

export const savedChatsReady = () => isMarkerApplied(AVA_CHATS_MARKER)

/** Q796: every turn saves the chat. Old chats of the owner go at the same time (Q795). */
export async function saveChatTurn(args: {
  ownerSub: string
  conversationId: string
  messages: SavedChatMessage[]
  tainted: boolean
  route: string | null
  clientName: string | null
  mbaNumber: string | null
}): Promise<void> {
  if (!args.ownerSub || !args.conversationId || args.messages.length === 0) return
  if (!(await savedChatsReady())) return
  const db = getDb()
  const values = {
    ownerSub: args.ownerSub,
    conversationId: args.conversationId,
    title: savedChatTitle(args.messages),
    route: args.route?.slice(0, 512) ?? null,
    clientName: args.clientName?.slice(0, 200) ?? null,
    mbaNumber: args.mbaNumber?.slice(0, 64) ?? null,
    messages: args.messages,
    tainted: args.tainted,
  }
  await db
    .insert(t)
    .values(values)
    .onConflictDoUpdate({
      target: [t.ownerSub, t.conversationId],
      set: {
        messages: values.messages,
        // A turn sent without a route keeps the saved one, so a Tasks chat stays a Tasks chat.
        route: sql`coalesce(${values.route}, ${t.route})`,
        clientName: sql`coalesce(${values.clientName}, ${t.clientName})`,
        mbaNumber: sql`coalesce(${values.mbaNumber}, ${t.mbaNumber})`,
        // Q797: a chat that read captured text stays tainted for good.
        tainted: sql`${t.tainted} OR ${values.tainted}`,
        updatedAt: sql`now()`,
      },
    })
  await db
    .delete(t)
    .where(and(eq(t.ownerSub, args.ownerSub), lt(t.updatedAt, sql`now() - make_interval(days => ${SAVED_CHAT_KEEP_DAYS})`)))
}

/** The owner's chats, newest first (at most 100). */
export async function listSavedChats(ownerSub: string): Promise<SavedChatSummary[]> {
  if (!ownerSub || !(await savedChatsReady())) return []
  const rows = await getDb()
    .select({
      conversationId: t.conversationId,
      title: t.title,
      route: t.route,
      clientName: t.clientName,
      mbaNumber: t.mbaNumber,
      tainted: t.tainted,
      updatedAt: isoUpdatedAt,
    })
    .from(t)
    .where(and(eq(t.ownerSub, ownerSub), sql`${t.updatedAt} > now() - make_interval(days => ${SAVED_CHAT_KEEP_DAYS})`))
    .orderBy(desc(t.updatedAt))
    .limit(100)
  return rows
}

/** One of the owner's chats, or null. */
export async function readSavedChat(ownerSub: string, conversationId: string): Promise<(SavedChatSummary & { messages: SavedChatMessage[] }) | null> {
  if (!ownerSub || !conversationId || !(await savedChatsReady())) return null
  const rows = await getDb()
    .select({
      conversationId: t.conversationId,
      title: t.title,
      route: t.route,
      clientName: t.clientName,
      mbaNumber: t.mbaNumber,
      tainted: t.tainted,
      updatedAt: isoUpdatedAt,
      messages: t.messages,
    })
    .from(t)
    .where(and(eq(t.ownerSub, ownerSub), eq(t.conversationId, conversationId)))
    .limit(1)
  const r = rows[0]
  if (!r) return null
  return {
    conversationId: r.conversationId,
    title: r.title,
    route: r.route,
    clientName: r.clientName,
    mbaNumber: r.mbaNumber,
    tainted: r.tainted,
    updatedAt: r.updatedAt,
    messages: coerceSavedMessages(r.messages),
  }
}

/** Whether the owner's saved chat is tainted (false when it isn't saved, or the store isn't ready). */
/**
 * True when the saved chat read captured text, or was last used on /tasks and
 * this turn comes from a page outside it (F14 c, enforced here as well as in the widget).
 */
export async function savedChatTainted(
  ownerSub: string,
  conversationId: string,
  clientRoute?: string | null,
): Promise<boolean> {
  if (!ownerSub || !conversationId || !(await savedChatsReady())) return false
  const rows = await getDb()
    .select({ tainted: t.tainted, route: t.route })
    .from(t)
    .where(and(eq(t.ownerSub, ownerSub), eq(t.conversationId, conversationId)))
    .limit(1)
  const row = rows[0]
  if (!row) return false
  return row.tainted === true || shouldResetConversationOnRouteChange(row.route, clientRoute)
}

export async function deleteSavedChat(ownerSub: string, conversationId: string): Promise<boolean> {
  if (!ownerSub || !conversationId || !(await savedChatsReady())) return false
  const gone = await getDb()
    .delete(t)
    .where(and(eq(t.ownerSub, ownerSub), eq(t.conversationId, conversationId)))
    .returning({ id: t.id })
  return gone.length > 0
}
