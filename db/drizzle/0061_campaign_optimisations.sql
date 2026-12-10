CREATE TABLE "campaign_optimisations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_optimisations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"logged_on" date NOT NULL,
	"line_item_id" text,
	"line_label" text,
	"change" text NOT NULL,
	"why" text NOT NULL,
	"logged_by" text NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "campaign_optimisations_change_check" CHECK (char_length(btrim("campaign_optimisations"."change")) BETWEEN 1 AND 500),
	CONSTRAINT "campaign_optimisations_why_check" CHECK (char_length(btrim("campaign_optimisations"."why")) BETWEEN 1 AND 500),
	CONSTRAINT "campaign_optimisations_line_label_check" CHECK ("campaign_optimisations"."line_label" IS NULL OR char_length("campaign_optimisations"."line_label") <= 200),
	CONSTRAINT "campaign_optimisations_logged_by_check" CHECK ("campaign_optimisations"."logged_by" = lower(btrim("campaign_optimisations"."logged_by")) AND char_length("campaign_optimisations"."logged_by") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "campaign_optimisations" ADD CONSTRAINT "campaign_optimisations_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "campaign_optimisations_mba_idx" ON "campaign_optimisations" USING btree ("mba_number","logged_on") WHERE archived_at IS NULL;