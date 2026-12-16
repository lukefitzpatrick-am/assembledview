CREATE TABLE "client_retainer_amounts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "client_retainer_amounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"retainer_id" bigint NOT NULL,
	"from_month" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"at_risk_cents" bigint DEFAULT 0 NOT NULL,
	"reason" text NOT NULL,
	"file_pathname" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_retainer_amounts_month_check" CHECK (extract(day FROM "client_retainer_amounts"."from_month") = 1),
	CONSTRAINT "client_retainer_amounts_amount_check" CHECK ("client_retainer_amounts"."amount_cents" >= 0),
	CONSTRAINT "client_retainer_amounts_risk_check" CHECK ("client_retainer_amounts"."at_risk_cents" >= 0 AND "client_retainer_amounts"."at_risk_cents" <= "client_retainer_amounts"."amount_cents")
);
--> statement-breakpoint
CREATE TABLE "client_retainers" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "client_retainers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_id" bigint NOT NULL,
	"label" text DEFAULT 'Media retainer' NOT NULL,
	"start_month" date NOT NULL,
	"end_month" date,
	"billing_frequency" text DEFAULT 'monthly' NOT NULL,
	"notice_days" integer,
	"rolls_over" boolean DEFAULT true NOT NULL,
	"review_every_months" integer,
	"next_review_on" date,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_by" text,
	"archived_at" timestamp with time zone,
	CONSTRAINT "client_retainers_start_check" CHECK (extract(day FROM "client_retainers"."start_month") = 1),
	CONSTRAINT "client_retainers_end_check" CHECK ("client_retainers"."end_month" IS NULL OR (extract(day FROM "client_retainers"."end_month") = 1 AND "client_retainers"."end_month" >= "client_retainers"."start_month")),
	CONSTRAINT "client_retainers_frequency_check" CHECK ("client_retainers"."billing_frequency" IN ('monthly', 'quarterly', 'annual')),
	CONSTRAINT "client_retainers_notice_check" CHECK ("client_retainers"."notice_days" IS NULL OR "client_retainers"."notice_days" >= 0),
	CONSTRAINT "client_retainers_review_check" CHECK ("client_retainers"."review_every_months" IS NULL OR "client_retainers"."review_every_months" > 0)
);
--> statement-breakpoint
ALTER TABLE "client_retainer_amounts" ADD CONSTRAINT "client_retainer_amounts_retainer_id_client_retainers_id_fk" FOREIGN KEY ("retainer_id") REFERENCES "public"."client_retainers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_retainers" ADD CONSTRAINT "client_retainers_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_retainer_amounts_retainer_idx" ON "client_retainer_amounts" USING btree ("retainer_id","from_month");--> statement-breakpoint
CREATE INDEX "client_retainers_client_idx" ON "client_retainers" USING btree ("client_id");