CREATE TABLE "pacing_line_snapshots" (
	"scope_key" text PRIMARY KEY NOT NULL,
	"as_of_date" date NOT NULL,
	"count_to_date" date NOT NULL,
	"lines" jsonb NOT NULL,
	"line_count" integer NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pacing_line_snapshots_lines_check" CHECK (jsonb_typeof("pacing_line_snapshots"."lines") = 'array'),
	CONSTRAINT "pacing_line_snapshots_count_check" CHECK ("pacing_line_snapshots"."line_count" >= 0)
);
