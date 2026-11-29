CREATE TABLE "codex_links" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "codex_links_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"from_kind" text NOT NULL,
	"from_id" bigint NOT NULL,
	"to_kind" text NOT NULL,
	"to_ref" text NOT NULL,
	"label" text,
	"owner_email" text,
	"created_by_email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codex_links_pair_unique" UNIQUE("from_kind","from_id","to_kind","to_ref"),
	CONSTRAINT "codex_links_from_kind_check" CHECK ("codex_links"."from_kind" IN ('task', 'note', 'decision', 'thread')),
	CONSTRAINT "codex_links_to_kind_check" CHECK ("codex_links"."to_kind" IN ('client', 'mba', 'line', 'billing', 'meeting', 'task', 'url', 'm365_mail', 'm365_message', 'm365_file')),
	CONSTRAINT "codex_links_to_ref_check" CHECK (length("codex_links"."to_ref") BETWEEN 1 AND 2000),
	CONSTRAINT "codex_links_label_check" CHECK ("codex_links"."label" IS NULL OR length("codex_links"."label") <= 300),
	CONSTRAINT "codex_links_owner_check" CHECK (("codex_links"."to_kind" LIKE 'm365\_%') = ("codex_links"."owner_email" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "idx_codex_links_target" ON "codex_links" USING btree ("to_kind","to_ref");