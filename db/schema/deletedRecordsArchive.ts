/**
 * deleted_records_archive (migration 0134). SQL is source of truth.
 * A cleanup copies each row it deletes here, whole, as JSON, in the same
 * transaction as the delete, so nothing is lost for good (first used by the
 * C-318 cleanup of plan masters with no version). Nothing in the app reads or
 * writes it. RLS on, no policies; no ava_readonly grant.
 */
import { bigint, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const deletedRecordsArchive = pgTable(
  "deleted_records_archive",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** The cleanup that wrote the row (a migration_markers key). */
    batchKey: text("batch_key").notNull(),
    sourceTable: text("source_table").notNull(),
    /** The source row's primary key as text; null when it has none. */
    sourceId: text("source_id"),
    mbaNumber: text("mba_number"),
    reason: text("reason").notNull(),
    /** The whole source row (to_jsonb). */
    rowData: jsonb("row_data").notNull(),
  },
  (table) => [
    index("deleted_records_archive_batch_idx").on(table.batchKey),
    index("deleted_records_archive_mba_idx").on(table.mbaNumber),
  ],
)
