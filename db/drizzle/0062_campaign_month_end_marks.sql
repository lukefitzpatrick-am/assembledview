CREATE TABLE "campaign_month_end_marks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_month_end_marks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"month" text NOT NULL,
	"item" text NOT NULL,
	"marked_by" text NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" text,
	CONSTRAINT "campaign_month_end_marks_month_check" CHECK ("campaign_month_end_marks"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "campaign_month_end_marks_item_check" CHECK ("campaign_month_end_marks"."item" IN ('partner_proformas', 'aa_proforma', 'delivery_locked')),
	CONSTRAINT "campaign_month_end_marks_marked_by_check" CHECK ("campaign_month_end_marks"."marked_by" = lower(btrim("campaign_month_end_marks"."marked_by")) AND char_length("campaign_month_end_marks"."marked_by") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "campaign_month_end_marks" ADD CONSTRAINT "campaign_month_end_marks_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_month_end_marks_active_uq" ON "campaign_month_end_marks" USING btree ("mba_number","month","item") WHERE archived_at IS NULL;