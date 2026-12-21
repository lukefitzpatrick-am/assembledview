CREATE TABLE "app_error_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "app_error_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"ref" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_email" text,
	"method" text NOT NULL,
	"route" text NOT NULL,
	"page" text,
	"action" text NOT NULL,
	"status" integer NOT NULL,
	"code" text NOT NULL,
	"field" text,
	"message" text NOT NULL,
	"cause" text,
	CONSTRAINT "app_error_events_ref_check" CHECK ("app_error_events"."ref" ~ '^[A-Z2-9]{6}$'),
	CONSTRAINT "app_error_events_text_check" CHECK (length("app_error_events"."message") <= 1000 AND length("app_error_events"."action") <= 200 AND length("app_error_events"."route") <= 300),
	CONSTRAINT "app_error_events_cause_check" CHECK ("app_error_events"."cause" IS NULL OR length("app_error_events"."cause") <= 2000)
);
--> statement-breakpoint
CREATE INDEX "idx_app_error_events_occurred" ON "app_error_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "idx_app_error_events_ref" ON "app_error_events" USING btree ("ref");