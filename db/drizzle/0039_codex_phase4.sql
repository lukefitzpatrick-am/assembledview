CREATE TABLE "codex_ava_usage" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_ava_usage_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"actor_email" text,
	"ref" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_ava_usage_kind_check" CHECK ("codex_ava_usage"."kind" IN ('draft', 'brief')),
	CONSTRAINT "codex_ava_usage_ref_check" CHECK (length("codex_ava_usage"."ref") BETWEEN 1 AND 100),
	CONSTRAINT "codex_ava_usage_cost_check" CHECK ("codex_ava_usage"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "codex_briefs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_briefs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_kind" text NOT NULL,
	"scope_ref" text NOT NULL,
	"week_of" date NOT NULL,
	"body" text NOT NULL,
	"summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_briefs_week_unique" UNIQUE("scope_kind","scope_ref","week_of"),
	CONSTRAINT "codex_briefs_scope_check" CHECK ("codex_briefs"."scope_kind" = 'client' AND "codex_briefs"."scope_ref" ~ '^[1-9][0-9]{0,18}$'),
	CONSTRAINT "codex_briefs_body_check" CHECK (length("codex_briefs"."body") BETWEEN 1 AND 20000),
	CONSTRAINT "codex_briefs_summary_check" CHECK ("codex_briefs"."summary" IS NULL OR length("codex_briefs"."summary") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "codex_notifications" DROP CONSTRAINT "codex_notifications_target_check";--> statement-breakpoint
CREATE INDEX "idx_codex_ava_usage_created" ON "codex_ava_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_codex_decisions_fts" ON "codex_decisions" USING gin (to_tsvector('english'::regconfig, "question" || ' ' || "choice" || ' ' || coalesce("rationale", '')));--> statement-breakpoint
CREATE INDEX "idx_codex_note_versions_fts" ON "codex_note_versions" USING gin (to_tsvector('english'::regconfig, "title" || ' ' || "body"));--> statement-breakpoint
CREATE INDEX "idx_codex_thread_messages_fts" ON "codex_thread_messages" USING gin (to_tsvector('english'::regconfig, "body"));--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD CONSTRAINT "codex_notifications_target_check" CHECK (("codex_notifications"."target_kind" IS NULL AND "codex_notifications"."target_ref" IS NULL) OR ("codex_notifications"."target_kind" IN ('note', 'thread', 'brief') AND "codex_notifications"."target_ref" IS NOT NULL AND length("codex_notifications"."target_ref") BETWEEN 1 AND 100));