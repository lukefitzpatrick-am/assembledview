CREATE TABLE "data_source_arrivals" (
	"day" date NOT NULL,
	"source_key" text NOT NULL,
	"state" text NOT NULL,
	"synced_at" text,
	"first_synced_at" text,
	"rows_yesterday" integer NOT NULL,
	"live_lines" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_source_arrivals_pkey" PRIMARY KEY("day","source_key"),
	CONSTRAINT "data_source_arrivals_state_check" CHECK ("data_source_arrivals"."state" IN ('on_time', 'late', 'partial', 'no_rows', 'missing', 'waiting', 'quiet', 'not_expected'))
);
