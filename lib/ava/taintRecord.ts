/**
 * The server's own taint record (4.1, closes the C-195 gap; switch
 * `ava_taint_record`, marker 0132_ava_taint_records). Every reply Ava gives in
 * a chat that read captured text is recorded against the person (Auth0 sub),
 * the chat id and the SHA-256 of the reply text. A later turn is tainted when
 * its chat id matches a row for that person (so dropping the marker and the
 * notice does not help), or when an earlier reply of MIN_MATCH_CHARS or more in
 * its history matches one from the last MATCH_DAYS days (a new chat id that
 * carries old replies verbatim, whitespace aside). It does not catch a browser
 * that edits the old replies' text and also changes the chat id. A request
 * with no chat id is keyed as NO_CONVERSATION_ID, so it is never unrecorded.
 * No reply text is stored. Rows older than KEEP_DAYS go as new ones are written.
 */
import "server-only"

import { createHash } from "node:crypto"

import { and, eq, gt, inArray, lt, or, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"

import { assistantTexts, type TaintHistoryMessage } from "./taintRules"

/** At most this many earlier replies are checked per turn (the newest). */
const MAX_HASHES = 200
/** Shorter replies ("Done.") are too common to taint other chats by their text alone. */
const MIN_MATCH_CHARS = 40
const MATCH_DAYS = 30
const KEEP_DAYS = 90
/** The key for a request that sent no usable chat id. */
export const NO_CONVERSATION_ID = "none"

const keyFor = (conversationId: string) => conversationId || NO_CONVERSATION_ID
const folded = (text: string) => text.replace(/\s+/g, " ").trim()

/** SHA-256 of the reply with whitespace runs folded, so line-ending changes in the browser still match. */
export function replyHash(text: string): string {
  return createHash("sha256").update(folded(text)).digest("hex")
}

export type TaintRecordStore = {
  anyMatch: (sub: string, conversationId: string, hashes: string[]) => Promise<boolean>
  insert: (sub: string, conversationId: string, hash: string) => Promise<void>
}

const LIVE: TaintRecordStore = {
  async anyMatch(sub, conversationId, hashes) {
    const t = schema.avaTaintRecords
    const recent = gt(t.createdAt, sql`now() - make_interval(days => ${MATCH_DAYS})`)
    const where = hashes.length
      ? and(eq(t.ownerSub, sub), or(eq(t.conversationId, conversationId), and(inArray(t.replyHash, hashes), recent)))
      : and(eq(t.ownerSub, sub), eq(t.conversationId, conversationId))
    const rows = await getDb().select({ id: t.id }).from(t).where(where).limit(1)
    return rows.length > 0
  },
  async insert(sub, conversationId, hash) {
    const t = schema.avaTaintRecords
    await getDb().insert(t).values({ ownerSub: sub, conversationId, replyHash: hash }).onConflictDoNothing()
    await getDb()
      .delete(t)
      .where(and(eq(t.ownerSub, sub), lt(t.createdAt, sql`now() - make_interval(days => ${KEEP_DAYS})`)))
  },
}

/** True when the server holds taint for this chat or any reply in its history. A failed read is tainted (fail closed). */
export async function serverTaint(
  input: { sub: string; conversationId: string; messages: readonly TaintHistoryMessage[] | null | undefined },
  store: TaintRecordStore = LIVE,
): Promise<boolean> {
  if (!input.sub) return true
  const long = assistantTexts(input.messages).filter((t) => folded(t).length >= MIN_MATCH_CHARS)
  const hashes = [...new Set(long.map(replyHash))].slice(-MAX_HASHES)
  try {
    return await store.anyMatch(input.sub, keyFor(input.conversationId), hashes)
  } catch (err) {
    console.error("[AVA] taint record read failed; treating the turn as tainted", err)
    return true
  }
}

/** Records a reply given in a tainted chat. A failed write is logged loudly; the marker and notice still travel. */
export async function recordTaint(
  input: { sub: string; conversationId: string; replyText: string },
  store: TaintRecordStore = LIVE,
): Promise<void> {
  if (!input.sub || !input.replyText.trim()) return
  try {
    await store.insert(input.sub, keyFor(input.conversationId), replyHash(input.replyText))
  } catch (err) {
    console.error("[AVA] TAINT RECORD WRITE FAILED: this tainted chat relies on the browser's marker and notice only", err)
  }
}
