/**
 * AVA taint record (0132, AUTHOR ONLY): one row per Ava reply given in a chat
 * that read captured text (4.1, C-195). Owner sub, chat id and the SHA-256 of
 * the reply text; no text. Read and written only behind switch
 * ava_taint_record (marker 0132_ava_taint_records). RLS on, no policies, no
 * ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

export const avaTaintRecords = pgTable(
  "ava_taint_records",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    ownerSub: text("owner_sub").notNull(),
    conversationId: text("conversation_id").notNull(),
    replyHash: text("reply_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("ava_taint_records_owner_check", sql`length(${table.ownerSub}) BETWEEN 1 AND 300`),
    check("ava_taint_records_conversation_check", sql`length(${table.conversationId}) BETWEEN 1 AND 200`),
    check("ava_taint_records_hash_check", sql`${table.replyHash} ~ '^[0-9a-f]{64}$'`),
    unique("ava_taint_records_reply_unique").on(table.ownerSub, table.conversationId, table.replyHash),
    index("idx_ava_taint_records_hash").on(table.ownerSub, table.replyHash, table.createdAt),
  ],
)
