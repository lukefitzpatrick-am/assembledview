ALTER TABLE "codex_notifications" ADD COLUMN "mba_number" text;--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD COLUMN "version_number" integer;--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD CONSTRAINT "codex_notifications_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "codex_notifications_mba_number_idx" ON "codex_notifications" USING btree ("mba_number");--> statement-breakpoint
ALTER TABLE "codex_notifications" ADD CONSTRAINT "codex_notifications_version_number_check" CHECK ("codex_notifications"."version_number" IS NULL OR "codex_notifications"."version_number" >= 1);