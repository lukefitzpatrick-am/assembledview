/**
 * The server's own taint record (4.1, closes the C-195 gap; switch
 * `ava_taint_record`, marker 0132_ava_taint_records). Every reply Ava gives in
 * a chat that read captured text is recorded against the person (Auth0 sub),
 * the chat id and the SHA-256 of the reply text. A later turn is tainted when
 * its chat id, or any earlier reply in its history, matches a row for that
 * person: a browser that drops the marker and the notice, or starts a new chat
 * id with the old replies, still gets a tainted turn. No reply text is stored.
 */
import "server-only"

import { createHash } from "node:crypto"

import { and, eq, inArray, or } from "drizzle-orm"

import { getDb, schema } from "@/db"

import { assistantTexts, type TaintHistoryMessage } from "./taintRules"

/** At most this many earlier replies are checked per turn (the newest). */
const MAX_HASHES = 200

/** SHA-256 of the reply with whitespace runs folded, so line-ending changes in the browser still match. */
export function replyHash(text: string): string {
  return createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex")
}

export type TaintRecordStore = {
  anyMatch: (sub: string, conversationId: string, hashes: string[]) => Promise<boolean>
  insert: (sub: string, conversationId: string, hash: string) => Promise<void>
}

const LIVE: TaintRecordStore = {
  async anyMatch(sub, conversationId, hashes) {
    const t = schema.avaTaintRecords
    const where = hashes.length
      ? and(eq(t.ownerSub, sub), or(eq(t.conversationId, conversationId), inArray(t.replyHash, hashes)))
      : and(eq(t.ownerSub, sub), eq(t.conversationId, conversationId))
    const rows = await getDb().select({ id: t.id }).from(t).where(where).limit(1)
    return rows.length > 0
  },
  async insert(sub, conversationId, hash) {
    await getDb()
      .insert(schema.avaTaintRecords)
      .values({ ownerSub: sub, conversationId, replyHash: hash })
      .onConflictDoNothing()
  },
}

/** True when the server holds taint for this chat or any reply in its history. A failed read is tainted (fail closed). */
export async function serverTaint(
  input: { sub: string; conversationId: string; messages: readonly TaintHistoryMessage[] | null | undefined },
  store: TaintRecordStore = LIVE,
): Promise<boolean> {
  if (!input.sub) return true
  const hashes = [...new Set(assistantTexts(input.messages).filter((t) => t.trim()).map(replyHash))].slice(-MAX_HASHES)
  try {
    return await store.anyMatch(input.sub, input.conversationId, hashes)
  } catch (err) {
    console.error("[AVA] taint record read failed; treating the turn as tainted", err)
    return true
  }
}

/** Records a reply given in a tainted chat. A failed write is logged; the marker and notice still travel. */
export async function recordTaint(
  input: { sub: string; conversationId: string; replyText: string },
  store: TaintRecordStore = LIVE,
): Promise<void> {
  if (!input.sub || !input.replyText.trim()) return
  try {
    await store.insert(input.sub, input.conversationId, replyHash(input.replyText))
  } catch (err) {
    console.error("[AVA] taint record write failed", err)
  }
}
