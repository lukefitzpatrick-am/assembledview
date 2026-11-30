CREATE TABLE "codex_decisions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_decisions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_kind" text NOT NULL,
	"scope_ref" text NOT NULL,
	"question" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"choice" text NOT NULL,
	"rationale" text,
	"decided_by_email" text NOT NULL,
	"decided_on" date NOT NULL,
	"plan_version_id" bigint,
	"supersedes_id" bigint,
	"created_by_email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_decisions_supersedes_unique" UNIQUE("supersedes_id"),
	CONSTRAINT "codex_decisions_scope_check" CHECK (("codex_decisions"."scope_kind" = 'client' AND "codex_decisions"."scope_ref" ~ '^[1-9][0-9]{0,18}$') OR ("codex_decisions"."scope_kind" = 'mba' AND "codex_decisions"."scope_ref" = lower("codex_decisions"."scope_ref") AND length("codex_decisions"."scope_ref") BETWEEN 1 AND 64)),
	CONSTRAINT "codex_decisions_question_check" CHECK (length(btrim("codex_decisions"."question")) BETWEEN 1 AND 500),
	CONSTRAINT "codex_decisions_choice_check" CHECK (length(btrim("codex_decisions"."choice")) BETWEEN 1 AND 500),
	CONSTRAINT "codex_decisions_rationale_check" CHECK ("codex_decisions"."rationale" IS NULL OR length("codex_decisions"."rationale") <= 4000),
	CONSTRAINT "codex_decisions_options_check" CHECK (jsonb_typeof("codex_decisions"."options") = 'array' AND jsonb_array_length("codex_decisions"."options") <= 10),
	CONSTRAINT "codex_decisions_not_self" CHECK ("codex_decisions"."supersedes_id" IS NULL OR "codex_decisions"."supersedes_id" <> "codex_decisions"."id")
);
--> statement-breakpoint
CREATE TABLE "codex_note_comments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_note_comments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"note_id" bigint NOT NULL,
	"body" text NOT NULL,
	"author_email" text NOT NULL,
	"author_name" text,
	"mentions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_note_comments_body_check" CHECK (length(btrim("codex_note_comments"."body")) BETWEEN 1 AND 10000),
	CONSTRAINT "codex_note_comments_mentions_check" CHECK (jsonb_typeof("codex_note_comments"."mentions") = 'array')
);
--> statement-breakpoint
CREATE TABLE "codex_note_versions" (
	"note_id" bigint NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"saved_by_email" text NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_note_versions_pkey" PRIMARY KEY("note_id","version"),
	CONSTRAINT "codex_note_versions_version_check" CHECK ("codex_note_versions"."version" >= 1),
	CONSTRAINT "codex_note_versions_title_check" CHECK (length(btrim("codex_note_versions"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "codex_note_versions_body_check" CHECK (length("codex_note_versions"."body") <= 100000)
);
--> statement-breakpoint
CREATE TABLE "codex_notes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_notes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_kind" text NOT NULL,
	"scope_ref" text NOT NULL,
	"title" text NOT NULL,
	"owner_email" text NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"lock_email" text,
	"lock_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "codex_notes_scope_check" CHECK (("codex_notes"."scope_kind" = 'client' AND "codex_notes"."scope_ref" ~ '^[1-9][0-9]{0,18}$') OR ("codex_notes"."scope_kind" = 'mba' AND "codex_notes"."scope_ref" = lower("codex_notes"."scope_ref") AND length("codex_notes"."scope_ref") BETWEEN 1 AND 64)),
	CONSTRAINT "codex_notes_title_check" CHECK (length(btrim("codex_notes"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "codex_notes_version_check" CHECK ("codex_notes"."current_version" >= 1),
	CONSTRAINT "codex_notes_lock_check" CHECK (("codex_notes"."lock_email" IS NULL) = ("codex_notes"."lock_until" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "codex_thread_followers" (
	"scope_kind" text NOT NULL,
	"scope_ref" text NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_thread_followers_pkey" PRIMARY KEY("scope_kind","scope_ref","email"),
	CONSTRAINT "codex_thread_followers_scope_check" CHECK ("codex_thread_followers"."scope_kind" IN ('client', 'mba')),
	CONSTRAINT "codex_thread_followers_email_check" CHECK ("codex_thread_followers"."email" = lower("codex_thread_followers"."email") AND length("codex_thread_followers"."email") BETWEEN 3 AND 320),
	CONSTRAINT "codex_thread_followers_reason_check" CHECK ("codex_thread_followers"."reason" IN ('manual', 'posted', 'mentioned', 'unfollowed'))
);
--> statement-breakpoint
CREATE TABLE "codex_thread_messages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_thread_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_kind" text NOT NULL,
	"scope_ref" text NOT NULL,
	"body" text NOT NULL,
	"mentions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"author_email" text NOT NULL,
	"author_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "codex_thread_messages_scope_check" CHECK (("codex_thread_messages"."scope_kind" = 'client' AND "codex_thread_messages"."scope_ref" ~ '^[1-9][0-9]{0,18}$') OR ("codex_thread_messages"."scope_kind" = 'mba' AND "codex_thread_messages"."scope_ref" = lower("codex_thread_messages"."scope_ref") AND length("codex_thread_messages"."scope_ref") BETWEEN 1 AND 64)),
	CONSTRAINT "codex_thread_messages_body_check" CHECK (length(btrim("codex_thread_messages"."body")) BETWEEN 1 AND 10000),
	CONSTRAINT "codex_thread_messages_mentions_check" CHECK (jsonb_typeof("codex_thread_messages"."mentions") = 'array')
);
--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD COLUMN "target_kind" text;--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD COLUMN "target_ref" text;--> statement-breakpoint
ALTER TABLE "codex_decisions" ADD CONSTRAINT "codex_decisions_plan_version_id_media_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."media_plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "codex_decisions" ADD CONSTRAINT "codex_decisions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "public"."codex_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "codex_note_comments" ADD CONSTRAINT "codex_note_comments_note_id_codex_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."codex_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "codex_note_versions" ADD CONSTRAINT "codex_note_versions_note_id_codex_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."codex_notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_codex_decisions_scope" ON "codex_decisions" USING btree ("scope_kind","scope_ref","decided_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_codex_note_comments_note" ON "codex_note_comments" USING btree ("note_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_codex_notes_scope" ON "codex_notes" USING btree ("scope_kind","scope_ref","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_codex_thread_messages_scope" ON "codex_thread_messages" USING btree ("scope_kind","scope_ref","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD CONSTRAINT "codex_notifications_target_check" CHECK (("codex_notifications"."target_kind" IS NULL AND "codex_notifications"."target_ref" IS NULL) OR ("codex_notifications"."target_kind" IN ('note', 'thread') AND "codex_notifications"."target_ref" IS NOT NULL AND length("codex_notifications"."target_ref") BETWEEN 1 AND 100));