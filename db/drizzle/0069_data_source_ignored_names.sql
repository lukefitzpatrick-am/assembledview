CREATE TABLE "data_source_ignored_names" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "data_source_ignored_names_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"channel" text NOT NULL,
	"platform_entity_id" text NOT NULL,
	"name" text,
	"reason" text NOT NULL,
	"ignored_by" text NOT NULL,
	"ignored_at" timestamp with time zone DEFAULT now() NOT NULL,
	"restored_by" text,
	"restored_at" timestamp with time zone,
	CONSTRAINT "data_source_ignored_names_reason_check" CHECK (char_length(btrim("data_source_ignored_names"."reason")) BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "data_source_ignored_names_live_uq" ON "data_source_ignored_names" USING btree ("channel","platform_entity_id") WHERE "data_source_ignored_names"."restored_at" IS NULL;