CREATE TABLE "deleted_records_archive" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "deleted_records_archive_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"batch_key" text NOT NULL,
	"source_table" text NOT NULL,
	"source_id" text,
	"mba_number" text,
	"reason" text NOT NULL,
	"row_data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "deleted_records_archive_batch_idx" ON "deleted_records_archive" USING btree ("batch_key");--> statement-breakpoint
CREATE INDEX "deleted_records_archive_mba_idx" ON "deleted_records_archive" USING btree ("mba_number");