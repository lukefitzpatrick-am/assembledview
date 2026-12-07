CREATE TABLE "campaign_follows" (
	"mba_number" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_follows_pkey" PRIMARY KEY("mba_number","email"),
	CONSTRAINT "campaign_follows_email_check" CHECK ("campaign_follows"."email" = lower(btrim("campaign_follows"."email")) AND char_length("campaign_follows"."email") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "campaign_follows" ADD CONSTRAINT "campaign_follows_mba_number_media_plan_masters_mba_number_fk" FOREIGN KEY ("mba_number") REFERENCES "public"."media_plan_masters"("mba_number") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "campaign_follows_email_idx" ON "campaign_follows" USING btree ("email");