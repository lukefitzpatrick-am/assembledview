CREATE TABLE "campaign_approvals" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_approvals_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"version_number" integer NOT NULL,
	"approved_on" date NOT NULL,
	"file_name" text NOT NULL,
	"web_url" text NOT NULL,
	"drive_item_id" text NOT NULL,
	"uploaded_by" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "campaign_approvals_version_check" CHECK ("campaign_approvals"."version_number" > 0),
	CONSTRAINT "campaign_approvals_web_url_check" CHECK ("campaign_approvals"."web_url" LIKE 'https://%'),
	CONSTRAINT "campaign_approvals_uploaded_by_check" CHECK ("campaign_approvals"."uploaded_by" = lower(btrim("campaign_approvals"."uploaded_by")) AND char_length("campaign_approvals"."uploaded_by") BETWEEN 3 AND 320)
);
--> statement-breakpoint
CREATE TABLE "plan_publish_notes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "plan_publish_notes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"version_number" integer NOT NULL,
	"note" text NOT NULL,
	"ava_drafted" boolean DEFAULT false NOT NULL,
	"written_by" text NOT NULL,
	"written_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "plan_publish_notes_version_check" CHECK ("plan_publish_notes"."version_number" > 0),
	CONSTRAINT "plan_publish_notes_note_check" CHECK (char_length("plan_publish_notes"."note") <= 300),
	CONSTRAINT "plan_publish_notes_written_by_check" CHECK ("plan_publish_notes"."written_by" = lower(btrim("plan_publish_notes"."written_by")) AND char_length("plan_publish_notes"."written_by") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "campaign_approvals" ADD CONSTRAINT "campaign_approvals_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "plan_publish_notes" ADD CONSTRAINT "plan_publish_notes_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "campaign_approvals_mba_idx" ON "campaign_approvals" USING btree ("mba_number") WHERE archived_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_publish_notes_active_uq" ON "plan_publish_notes" USING btree ("mba_number","version_number") WHERE archived_at IS NULL;