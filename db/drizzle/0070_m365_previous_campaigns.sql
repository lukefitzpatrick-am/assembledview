CREATE TABLE "m365_campaign_moves" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m365_campaign_moves_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mba_number" text NOT NULL,
	"client_code" text NOT NULL,
	"reason" text NOT NULL,
	"team_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"site_path" text NOT NULL,
	"item_id" text NOT NULL,
	"folder_name" text NOT NULL,
	"fy" text NOT NULL,
	"from_parent_id" text NOT NULL,
	"to_parent_id" text NOT NULL,
	"from_web_url" text NOT NULL,
	"to_web_url" text NOT NULL,
	"channel_archived" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"moved_by" text NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	"undone_by_email" text,
	CONSTRAINT "m365_campaign_moves_reason_check" CHECK ("m365_campaign_moves"."reason" IN ('cancelled', 'ended', 'person'))
);
--> statement-breakpoint
CREATE TABLE "m365_previous_campaign_clients" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m365_previous_campaign_clients_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_code" text NOT NULL,
	"turned_on_by" text NOT NULL,
	"turned_on_at" timestamp with time zone DEFAULT now() NOT NULL,
	"turned_off_at" timestamp with time zone,
	"turned_off_by" text,
	CONSTRAINT "m365_previous_campaign_clients_code_check" CHECK ("m365_previous_campaign_clients"."client_code" = lower(btrim("m365_previous_campaign_clients"."client_code")) AND "m365_previous_campaign_clients"."client_code" <> '')
);
--> statement-breakpoint
ALTER TABLE "m365_folder_templates" DROP CONSTRAINT "m365_folder_templates_kind_check";--> statement-breakpoint
CREATE UNIQUE INDEX "m365_campaign_moves_active_uq" ON "m365_campaign_moves" USING btree (lower("mba_number")) WHERE "m365_campaign_moves"."undone_at" IS NULL;--> statement-breakpoint
CREATE INDEX "m365_campaign_moves_mba_idx" ON "m365_campaign_moves" USING btree (lower("mba_number"),"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "m365_campaign_moves_moved_at_idx" ON "m365_campaign_moves" USING btree ("moved_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "m365_previous_campaign_clients_on_uq" ON "m365_previous_campaign_clients" USING btree ("client_code") WHERE "m365_previous_campaign_clients"."turned_off_at" IS NULL;--> statement-breakpoint
ALTER TABLE "m365_folder_templates" ADD CONSTRAINT "m365_folder_templates_kind_check" CHECK ("m365_folder_templates"."kind" IN ('campaign', 'client_general'));