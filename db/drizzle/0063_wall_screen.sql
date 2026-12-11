CREATE TABLE "screen_links" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "screen_links_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "screen_links_label_check" CHECK (char_length(btrim("screen_links"."label")) BETWEEN 1 AND 80),
	CONSTRAINT "screen_links_revoked_pair_check" CHECK (("screen_links"."revoked_at" IS NULL) = ("screen_links"."revoked_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "screen_snapshots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "screen_snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"built_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	"duration_ms" integer,
	CONSTRAINT "screen_snapshots_payload_check" CHECK (jsonb_typeof("screen_snapshots"."payload") = 'object')
);
--> statement-breakpoint
CREATE INDEX "screen_snapshots_built_at_idx" ON "screen_snapshots" USING btree ("built_at" DESC NULLS LAST);