CREATE TABLE "ava_taint_records" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ava_taint_records_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"owner_sub" text NOT NULL,
	"conversation_id" text NOT NULL,
	"reply_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ava_taint_records_reply_unique" UNIQUE("owner_sub","conversation_id","reply_hash"),
	CONSTRAINT "ava_taint_records_owner_check" CHECK (length("ava_taint_records"."owner_sub") BETWEEN 1 AND 300),
	CONSTRAINT "ava_taint_records_conversation_check" CHECK (length("ava_taint_records"."conversation_id") BETWEEN 1 AND 200),
	CONSTRAINT "ava_taint_records_hash_check" CHECK ("ava_taint_records"."reply_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX "idx_ava_taint_records_hash" ON "ava_taint_records" USING btree ("owner_sub","reply_hash","created_at");