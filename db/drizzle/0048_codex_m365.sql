CREATE TABLE "codex_m365_connections" (
	"owner_email" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"ms_user_id" text NOT NULL,
	"ms_account" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"token_iv" text NOT NULL,
	"key_version" smallint NOT NULL,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "codex_m365_owner_lower_check" CHECK ("codex_m365_connections"."owner_email" = lower("codex_m365_connections"."owner_email") AND length("codex_m365_connections"."owner_email") BETWEEN 3 AND 320),
	CONSTRAINT "codex_m365_key_version_check" CHECK ("codex_m365_connections"."key_version" >= 1),
	CONSTRAINT "codex_m365_token_check" CHECK (length("codex_m365_connections"."refresh_token_enc") BETWEEN 16 AND 16000 AND length("codex_m365_connections"."token_iv") BETWEEN 8 AND 64)
);
