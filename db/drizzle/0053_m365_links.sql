CREATE TABLE "m365_links" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m365_links_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"record_type" text NOT NULL,
	"record_key" text NOT NULL,
	"client_code" text NOT NULL,
	"team_id" text,
	"channel_id" text,
	"drive_id" text,
	"item_id" text,
	"name" text NOT NULL,
	"web_url" text NOT NULL,
	"channel_web_url" text,
	"linked_by" text NOT NULL,
	"created_by_email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_email" text,
	CONSTRAINT "m365_links_record_type_check" CHECK ("m365_links"."record_type" IN ('client', 'campaign', 'not_a_campaign')),
	CONSTRAINT "m365_links_linked_by_check" CHECK ("m365_links"."linked_by" IN ('matched', 'person')),
	CONSTRAINT "m365_links_client_code_check" CHECK ("m365_links"."client_code" = lower(btrim("m365_links"."client_code")) AND "m365_links"."client_code" <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "m365_links_active_record_uq" ON "m365_links" USING btree ("record_type",lower("record_key")) WHERE "m365_links"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "m365_links_client_code_idx" ON "m365_links" USING btree ("client_code");