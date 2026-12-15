CREATE TABLE "client_onboarding_items" (
	"client_id" bigint NOT NULL,
	"item_key" text NOT NULL,
	"state" text NOT NULL,
	"note" text,
	"owner_email" text,
	"waiting_since" date,
	"done_by" text,
	"done_at" timestamp with time zone,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_onboarding_items_pkey" PRIMARY KEY("client_id","item_key"),
	CONSTRAINT "client_onboarding_items_state_check" CHECK ("client_onboarding_items"."state" IN ('todo', 'waiting', 'done', 'not_needed'))
);
--> statement-breakpoint
CREATE TABLE "client_onboarding_template_items" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "client_onboarding_template_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"template" text NOT NULL,
	"item_key" text NOT NULL,
	"phase" smallint NOT NULL,
	"label" text NOT NULL,
	"owner_role" text NOT NULL,
	"how" text NOT NULL,
	"due_day" integer NOT NULL,
	"required" text NOT NULL,
	"auto_rule" text,
	"sort" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" text DEFAULT 'seed@0168' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_onboarding_template_items_uq" UNIQUE("template","item_key"),
	CONSTRAINT "client_onboarding_template_items_template_check" CHECK ("client_onboarding_template_items"."template" IN ('full', 'light')),
	CONSTRAINT "client_onboarding_template_items_phase_check" CHECK ("client_onboarding_template_items"."phase" BETWEEN 1 AND 5),
	CONSTRAINT "client_onboarding_template_items_due_check" CHECK ("client_onboarding_template_items"."due_day" BETWEEN 0 AND 365),
	CONSTRAINT "client_onboarding_template_items_required_check" CHECK ("client_onboarding_template_items"."required" IN ('R', 'D30'))
);
--> statement-breakpoint
CREATE TABLE "client_setups" (
	"client_id" bigint PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'setting_up' NOT NULL,
	"template" text DEFAULT 'full' NOT NULL,
	"start_date" date NOT NULL,
	"lead_email" text,
	"opportunity_id" bigint,
	"started_by" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_by" text,
	"closed_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_setups_status_check" CHECK ("client_setups"."status" IN ('setting_up', 'active', 'archived')),
	CONSTRAINT "client_setups_template_check" CHECK ("client_setups"."template" IN ('full', 'light'))
);
--> statement-breakpoint
ALTER TABLE "client_onboarding_items" ADD CONSTRAINT "client_onboarding_items_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_setups" ADD CONSTRAINT "client_setups_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_setups_status_idx" ON "client_setups" USING btree ("status");