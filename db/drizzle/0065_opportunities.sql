CREATE TABLE "opportunities" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opportunities_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"client_id" bigint,
	"stage" text DEFAULT 'lead' NOT NULL,
	"owner_email" text NOT NULL,
	"value_cents" bigint,
	"source" text,
	"next_step" text,
	"next_step_due" date,
	"nda" boolean DEFAULT false NOT NULL,
	"notes" text,
	"lost_reason" text,
	"codex_project_id" bigint,
	"teams_status" text DEFAULT 'none' NOT NULL,
	"teams_error" text,
	"team_id" text,
	"channel_id" text,
	"channel_web_url" text,
	"folder_item_id" text,
	"folder_web_url" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "opportunities_name_check" CHECK (char_length(btrim("opportunities"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "opportunities_stage_check" CHECK ("opportunities"."stage" IN ('lead', 'rfp', 'pitch', 'won', 'lost')),
	CONSTRAINT "opportunities_owner_check" CHECK ("opportunities"."owner_email" = lower(btrim("opportunities"."owner_email")) AND char_length("opportunities"."owner_email") BETWEEN 3 AND 320),
	CONSTRAINT "opportunities_value_check" CHECK ("opportunities"."value_cents" IS NULL OR "opportunities"."value_cents" >= 0),
	CONSTRAINT "opportunities_source_check" CHECK ("opportunities"."source" IS NULL OR "opportunities"."source" IN ('referral', 'tender', 'inbound', 'outbound')),
	CONSTRAINT "opportunities_next_step_check" CHECK ("opportunities"."next_step" IS NULL OR char_length("opportunities"."next_step") <= 300),
	CONSTRAINT "opportunities_notes_check" CHECK ("opportunities"."notes" IS NULL OR char_length("opportunities"."notes") <= 4000),
	CONSTRAINT "opportunities_lost_reason_check" CHECK ("opportunities"."lost_reason" IS NULL OR char_length("opportunities"."lost_reason") <= 500),
	CONSTRAINT "opportunities_teams_status_check" CHECK ("opportunities"."teams_status" IN ('none', 'pending', 'ready', 'failed', 'linked'))
);
--> statement-breakpoint
CREATE TABLE "opportunity_stage_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "opportunity_stage_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"opportunity_id" bigint NOT NULL,
	"from_stage" text,
	"to_stage" text NOT NULL,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_codex_project_id_codex_projects_id_fk" FOREIGN KEY ("codex_project_id") REFERENCES "public"."codex_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_stage_events" ADD CONSTRAINT "opportunity_stage_events_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_channel_uq" ON "opportunities" USING btree ("channel_id") WHERE channel_id IS NOT NULL AND archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "opportunities_stage_idx" ON "opportunities" USING btree ("stage") WHERE archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "opportunity_stage_events_opp_idx" ON "opportunity_stage_events" USING btree ("opportunity_id","changed_at");