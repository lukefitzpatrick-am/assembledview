CREATE TABLE "campaign_setups" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_setups_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"master_id" bigint NOT NULL,
	"mba_number" text NOT NULL,
	"request_id" text NOT NULL,
	"account_lead_email" text NOT NULL,
	"team_emails" text[] DEFAULT '{}' NOT NULL,
	"response_due_on" date NOT NULL,
	"approval_due_on" date,
	"how_briefed" text,
	"teams_skipped_reason" text,
	"brief_files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"brief_confirmed_at" timestamp with time zone,
	"brief_confirmed_by" text,
	"created_by_email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "campaign_setups_master_uq" UNIQUE("master_id"),
	CONSTRAINT "campaign_setups_request_uq" UNIQUE("request_id"),
	CONSTRAINT "campaign_setups_mba_lower_check" CHECK ("campaign_setups"."mba_number" = lower(btrim("campaign_setups"."mba_number")) AND "campaign_setups"."mba_number" <> ''),
	CONSTRAINT "campaign_setups_how_briefed_check" CHECK ("campaign_setups"."how_briefed" IS NULL OR "campaign_setups"."how_briefed" IN ('email', 'meeting', 'other')),
	CONSTRAINT "campaign_setups_skip_reason_check" CHECK ("campaign_setups"."teams_skipped_reason" IS NULL OR btrim("campaign_setups"."teams_skipped_reason") <> ''),
	CONSTRAINT "campaign_setups_team_check" CHECK (cardinality("campaign_setups"."team_emails") <= 10),
	CONSTRAINT "campaign_setups_brief_files_check" CHECK (jsonb_typeof("campaign_setups"."brief_files") = 'array')
);
--> statement-breakpoint
ALTER TABLE "campaign_setups" ADD CONSTRAINT "campaign_setups_master_id_media_plan_masters_id_fk" FOREIGN KEY ("master_id") REFERENCES "public"."media_plan_masters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_setups_mba_active_uq" ON "campaign_setups" USING btree ("mba_number") WHERE archived_at IS NULL;