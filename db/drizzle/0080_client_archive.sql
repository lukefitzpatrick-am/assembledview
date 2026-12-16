ALTER TABLE "clients" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "archived_by" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "archived_reason" text;