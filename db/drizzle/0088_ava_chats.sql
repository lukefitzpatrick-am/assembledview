CREATE TABLE "ava_chats" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ava_chats_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"owner_sub" text NOT NULL,
	"conversation_id" text NOT NULL,
	"title" text NOT NULL,
	"route" text,
	"client_name" text,
	"mba_number" text,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tainted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ava_chats_conversation_unique" UNIQUE("owner_sub","conversation_id"),
	CONSTRAINT "ava_chats_owner_check" CHECK (length("ava_chats"."owner_sub") BETWEEN 1 AND 300),
	CONSTRAINT "ava_chats_conversation_check" CHECK ("ava_chats"."conversation_id" ~ '^[A-Za-z0-9-]{8,64}$'),
	CONSTRAINT "ava_chats_title_check" CHECK (length("ava_chats"."title") BETWEEN 1 AND 120),
	CONSTRAINT "ava_chats_route_check" CHECK ("ava_chats"."route" IS NULL OR length("ava_chats"."route") <= 512),
	CONSTRAINT "ava_chats_client_check" CHECK ("ava_chats"."client_name" IS NULL OR length("ava_chats"."client_name") <= 200),
	CONSTRAINT "ava_chats_mba_check" CHECK ("ava_chats"."mba_number" IS NULL OR length("ava_chats"."mba_number") <= 64),
	CONSTRAINT "ava_chats_messages_check" CHECK (jsonb_typeof("ava_chats"."messages") = 'array')
);
--> statement-breakpoint
CREATE INDEX "idx_ava_chats_owner_updated" ON "ava_chats" USING btree ("owner_sub","updated_at");