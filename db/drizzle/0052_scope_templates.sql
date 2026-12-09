CREATE TABLE "scope_templates" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scope_templates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"scope_type" text NOT NULL,
	"body" jsonb NOT NULL,
	"approved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "scope_templates_type_check" CHECK ("scope_templates"."scope_type" IN ('seo','ai_search','seo_ai_search','digital_decode','found_or_forgotten','pilot_or_passenger','organic_social','influencer','other')),
	CONSTRAINT "scope_templates_body_check" CHECK (jsonb_typeof("scope_templates"."body") = 'object')
);
--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "scope_type" text;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "bill_shape" text;--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD COLUMN "valued_at_cents" bigint;--> statement-breakpoint
CREATE INDEX "scope_templates_type_idx" ON "scope_templates" USING btree ("scope_type","id" DESC);--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD CONSTRAINT "scope_of_work_scope_type_check" CHECK ("scope_of_work"."scope_type" IS NULL OR "scope_of_work"."scope_type" IN ('seo','ai_search','seo_ai_search','digital_decode','found_or_forgotten','pilot_or_passenger','organic_social','influencer','other'));--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD CONSTRAINT "scope_of_work_bill_shape_check" CHECK ("scope_of_work"."bill_shape" IS NULL OR "scope_of_work"."bill_shape" IN ('retainer','one_off','complimentary'));--> statement-breakpoint
ALTER TABLE "scope_of_work" ADD CONSTRAINT "scope_of_work_valued_at_check" CHECK ("scope_of_work"."valued_at_cents" IS NULL OR "scope_of_work"."valued_at_cents" >= 0);