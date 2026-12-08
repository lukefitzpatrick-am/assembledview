CREATE TABLE "pacing_line_actions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pacing_line_actions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"line_item_id" text NOT NULL,
	"issue_kind" text NOT NULL,
	"actioned_by" text NOT NULL,
	"actioned_by_name" text,
	"note" text,
	"actioned_on" date NOT NULL,
	"hidden_until" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	"undone_by" text,
	CONSTRAINT "pacing_line_actions_line_item_id_check" CHECK ("pacing_line_actions"."line_item_id" = lower(btrim("pacing_line_actions"."line_item_id")) AND char_length("pacing_line_actions"."line_item_id") BETWEEN 1 AND 200),
	CONSTRAINT "pacing_line_actions_issue_kind_check" CHECK ("pacing_line_actions"."issue_kind" IN ('behind', 'over_pacing', 'ahead', 'kpi_off', 'no_delivery')),
	CONSTRAINT "pacing_line_actions_actioned_by_check" CHECK ("pacing_line_actions"."actioned_by" = lower(btrim("pacing_line_actions"."actioned_by")) AND char_length("pacing_line_actions"."actioned_by") BETWEEN 3 AND 320),
	CONSTRAINT "pacing_line_actions_name_check" CHECK ("pacing_line_actions"."actioned_by_name" IS NULL OR char_length("pacing_line_actions"."actioned_by_name") <= 200),
	CONSTRAINT "pacing_line_actions_note_check" CHECK ("pacing_line_actions"."note" IS NULL OR char_length("pacing_line_actions"."note") <= 500),
	CONSTRAINT "pacing_line_actions_dates_check" CHECK ("pacing_line_actions"."hidden_until" >= "pacing_line_actions"."actioned_on")
);
--> statement-breakpoint
ALTER TABLE "pacing_line_actions" ADD CONSTRAINT "pacing_line_actions_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "pacing_line_actions_hidden_until_idx" ON "pacing_line_actions" USING btree ("hidden_until");