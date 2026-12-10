ALTER TABLE "m365_links" DROP CONSTRAINT "m365_links_linked_by_check";--> statement-breakpoint
ALTER TABLE "m365_links" ADD COLUMN "status" text DEFAULT 'ready' NOT NULL;--> statement-breakpoint
ALTER TABLE "m365_links" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "m365_links" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "m365_links" ADD CONSTRAINT "m365_links_status_check" CHECK ("m365_links"."status" IN ('ready', 'pending', 'failed'));--> statement-breakpoint
ALTER TABLE "m365_links" ADD CONSTRAINT "m365_links_linked_by_check" CHECK ("m365_links"."linked_by" IN ('matched', 'person', 'created'));