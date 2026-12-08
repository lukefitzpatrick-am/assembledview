CREATE TABLE "ava_inbox_scans" (
	"owner_email" text PRIMARY KEY NOT NULL,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	CONSTRAINT "ava_inbox_scans_owner_check" CHECK ("ava_inbox_scans"."owner_email" = lower("ava_inbox_scans"."owner_email")),
	CONSTRAINT "ava_inbox_scans_error_check" CHECK ("ava_inbox_scans"."last_error" IS NULL OR length("ava_inbox_scans"."last_error") <= 200)
);
--> statement-breakpoint
CREATE TABLE "ava_inbox_suggestions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ava_inbox_suggestions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"owner_email" text NOT NULL,
	"source_kind" text NOT NULL,
	"source_ref" text NOT NULL,
	"source_link" text,
	"received_at" timestamp with time zone,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"due_date" date,
	"client_id" bigint,
	"status" text DEFAULT 'proposed' NOT NULL,
	"created_task_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "ava_inbox_suggestions_source_unique" UNIQUE("owner_email","source_kind","source_ref"),
	CONSTRAINT "ava_inbox_suggestions_source_kind_check" CHECK ("ava_inbox_suggestions"."source_kind" IN ('mail', 'teams', 'calendar')),
	CONSTRAINT "ava_inbox_suggestions_kind_check" CHECK ("ava_inbox_suggestions"."kind" IN ('action', 'reply', 'meeting')),
	CONSTRAINT "ava_inbox_suggestions_status_check" CHECK ("ava_inbox_suggestions"."status" IN ('proposed', 'accepted', 'dismissed')),
	CONSTRAINT "ava_inbox_suggestions_title_check" CHECK (length("ava_inbox_suggestions"."title") BETWEEN 1 AND 200),
	CONSTRAINT "ava_inbox_suggestions_note_check" CHECK ("ava_inbox_suggestions"."note" IS NULL OR length("ava_inbox_suggestions"."note") <= 300),
	CONSTRAINT "ava_inbox_suggestions_ref_check" CHECK (length("ava_inbox_suggestions"."source_ref") <= 512),
	CONSTRAINT "ava_inbox_suggestions_link_check" CHECK ("ava_inbox_suggestions"."source_link" IS NULL OR (length("ava_inbox_suggestions"."source_link") <= 2000 AND "ava_inbox_suggestions"."source_link" LIKE 'https://%')),
	CONSTRAINT "ava_inbox_suggestions_owner_check" CHECK ("ava_inbox_suggestions"."owner_email" = lower("ava_inbox_suggestions"."owner_email"))
);
--> statement-breakpoint
ALTER TABLE "ava_action_log" DROP CONSTRAINT "ava_action_log_action_check";--> statement-breakpoint
ALTER TABLE "ava_inbox_suggestions" ADD CONSTRAINT "ava_inbox_suggestions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ava_inbox_suggestions" ADD CONSTRAINT "ava_inbox_suggestions_created_task_id_fkey" FOREIGN KEY ("created_task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ava_inbox_suggestions_owner" ON "ava_inbox_suggestions" USING btree ("owner_email","status","created_at");--> statement-breakpoint
ALTER TABLE "ava_action_log" ADD CONSTRAINT "ava_action_log_action_check" CHECK ("ava_action_log"."action" IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision', 'client_brain_save'));