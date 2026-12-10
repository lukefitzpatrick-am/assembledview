CREATE TABLE "campaign_step_marks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_step_marks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"step" text NOT NULL,
	"version_number" integer,
	"marked_by" text NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "campaign_step_marks_step_check" CHECK ("campaign_step_marks"."step" IN ('brief_confirmed', 'response_presented', 'peer_reviewed', 'closed')),
	CONSTRAINT "campaign_step_marks_version_check" CHECK (("campaign_step_marks"."step" = 'peer_reviewed') = ("campaign_step_marks"."version_number" IS NOT NULL AND "campaign_step_marks"."version_number" > 0)),
	CONSTRAINT "campaign_step_marks_marked_by_check" CHECK ("campaign_step_marks"."marked_by" = lower(btrim("campaign_step_marks"."marked_by")) AND char_length("campaign_step_marks"."marked_by") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "campaign_step_marks" ADD CONSTRAINT "campaign_step_marks_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_step_marks_active_uq" ON "campaign_step_marks" USING btree ("mba_number","step",coalesce("version_number", 0)) WHERE archived_at IS NULL;