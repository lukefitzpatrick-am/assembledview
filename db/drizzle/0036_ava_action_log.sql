CREATE TABLE "ava_action_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ava_action_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"action" text NOT NULL,
	"proposal_hash" text NOT NULL,
	"ask" text,
	"proposal" jsonb NOT NULL,
	"proposed_by_email" text NOT NULL,
	"confirmed_by_email" text,
	"second_confirmed_by_email" text,
	"status" text DEFAULT 'proposed' NOT NULL,
	"result_ref" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ava_action_log_hash_unique" UNIQUE("proposal_hash"),
	CONSTRAINT "ava_action_log_action_check" CHECK ("ava_action_log"."action" IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision')),
	CONSTRAINT "ava_action_log_status_check" CHECK ("ava_action_log"."status" IN ('proposed', 'awaiting_second', 'applying', 'applied', 'failed', 'refused')),
	CONSTRAINT "ava_action_log_ask_check" CHECK ("ava_action_log"."ask" IS NULL OR length("ava_action_log"."ask") <= 4000),
	CONSTRAINT "ava_action_log_second_check" CHECK ("ava_action_log"."second_confirmed_by_email" IS NULL OR "ava_action_log"."second_confirmed_by_email" <> "ava_action_log"."confirmed_by_email")
);
--> statement-breakpoint
CREATE INDEX "idx_ava_action_log_status" ON "ava_action_log" USING btree ("status","created_at");