CREATE TABLE "web_vitals" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "web_vitals_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"metric" text NOT NULL,
	"value" double precision NOT NULL,
	"rating" text NOT NULL,
	"route" text NOT NULL,
	CONSTRAINT "web_vitals_metric_check" CHECK ("web_vitals"."metric" IN ('CLS', 'FCP', 'FID', 'INP', 'LCP', 'TTFB')),
	CONSTRAINT "web_vitals_value_check" CHECK ("web_vitals"."value" >= 0),
	CONSTRAINT "web_vitals_rating_check" CHECK ("web_vitals"."rating" IN ('good', 'needs-improvement', 'poor', 'unknown')),
	CONSTRAINT "web_vitals_route_check" CHECK (char_length("web_vitals"."route") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE INDEX "web_vitals_recorded_at_idx" ON "web_vitals" USING btree ("recorded_at");