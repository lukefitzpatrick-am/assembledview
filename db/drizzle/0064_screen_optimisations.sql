CREATE TABLE "screen_optimisation_days" (
	"day" date NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"account_name" text NOT NULL,
	"human_changes" integer NOT NULL,
	"source" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"imported_by" text NOT NULL,
	CONSTRAINT "screen_optimisation_days_pkey" PRIMARY KEY("day","platform","account_id"),
	CONSTRAINT "screen_optimisation_days_platform_check" CHECK ("screen_optimisation_days"."platform" IN ('google_ads', 'meta')),
	CONSTRAINT "screen_optimisation_days_account_id_check" CHECK ("screen_optimisation_days"."account_id" ~ '^[0-9-]{1,40}$'),
	CONSTRAINT "screen_optimisation_days_account_name_check" CHECK (char_length(btrim("screen_optimisation_days"."account_name")) BETWEEN 1 AND 120),
	CONSTRAINT "screen_optimisation_days_changes_check" CHECK ("screen_optimisation_days"."human_changes" >= 0),
	CONSTRAINT "screen_optimisation_days_source_check" CHECK ("screen_optimisation_days"."source" IN ('connector_import', 'ava'))
);
