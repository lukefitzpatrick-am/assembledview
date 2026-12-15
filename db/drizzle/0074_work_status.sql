CREATE TABLE "work_status_items" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"area" text,
	"step" smallint NOT NULL,
	"waiting_on" text,
	"on_hold" boolean DEFAULT false NOT NULL,
	"raised_by" text,
	"raised_by_emails" text[] DEFAULT '{}' NOT NULL,
	"raised_on" date,
	"next_step" text,
	"clients" text,
	"reference" text,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"live_on" date,
	"hidden" boolean DEFAULT false NOT NULL,
	"title_override" text,
	"next_step_override" text,
	"edited_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_status_items_key_check" CHECK ("work_status_items"."key" ~ '^[a-z][a-z0-9_-]{0,19}:[A-Za-z0-9._-]{1,79}$'),
	CONSTRAINT "work_status_items_kind_check" CHECK ("work_status_items"."kind" IN ('fix', 'feature', 'improvement')),
	CONSTRAINT "work_status_items_title_check" CHECK (char_length(btrim("work_status_items"."title")) BETWEEN 1 AND 140),
	CONSTRAINT "work_status_items_step_check" CHECK ("work_status_items"."step" BETWEEN 0 AND 5),
	CONSTRAINT "work_status_items_history_check" CHECK (jsonb_typeof("work_status_items"."history") = 'array'),
	CONSTRAINT "work_status_items_override_check" CHECK (("work_status_items"."title_override" IS NULL OR char_length(btrim("work_status_items"."title_override")) BETWEEN 1 AND 140)
      AND ("work_status_items"."next_step_override" IS NULL OR char_length("work_status_items"."next_step_override") <= 300))
);
--> statement-breakpoint
CREATE TABLE "work_status_runs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_status_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"ran_at" timestamp with time zone DEFAULT now() NOT NULL,
	"item_count" integer NOT NULL,
	"went_live" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "work_status_items_changed_idx" ON "work_status_items" USING btree ("changed_at" DESC NULLS LAST);