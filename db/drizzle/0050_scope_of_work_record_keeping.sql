CREATE TABLE "scope_of_work_versions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scope_of_work_versions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_of_work_id" bigint NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "scope_of_work_versions_version_check" CHECK ("scope_of_work_versions"."version" >= 1),
	CONSTRAINT "scope_of_work_versions_snapshot_check" CHECK (jsonb_typeof("scope_of_work_versions"."snapshot") = 'object')
);
--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "client_id" bigint;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "signed_by_name" text;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "signed_on" date;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "signed_file_url" text;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "signed_marked_by" text;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "closed_on" date;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "closed_reason" text;--> statement-breakpoint
ALTER TABLE "scope_of_work_versions" ADD CONSTRAINT "scope_of_work_versions_scope_fk" FOREIGN KEY ("scope_of_work_id") REFERENCES "public"."scope_of_work"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scope_of_work_versions_scope_version_idx" ON "scope_of_work_versions" USING btree ("scope_of_work_id","version");--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD CONSTRAINT "scope_of_work_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_scope_of_work_client_id" ON "scope_of_work" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scope_of_work_scope_id_unique_idx" ON "scope_of_work" USING btree (lower(btrim("scope_id"))) WHERE btrim(coalesce("scope_of_work"."scope_id", '')) <> '';--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD CONSTRAINT "scope_of_work_closed_on_month_check" CHECK ("scope_of_work"."closed_on" IS NULL OR extract(day FROM "scope_of_work"."closed_on") = 1);