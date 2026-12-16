CREATE TABLE "client_follows" (
	"client_id" bigint NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_follows_pkey" PRIMARY KEY("client_id","email"),
	CONSTRAINT "client_follows_email_check" CHECK ("client_follows"."email" = lower(btrim("client_follows"."email")) AND char_length("client_follows"."email") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "client_follows" ADD CONSTRAINT "client_follows_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_follows_email_idx" ON "client_follows" USING btree ("email");