CREATE TABLE "client_contract_files" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "client_contract_files_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"document" text NOT NULL,
	"file_name" text,
	"blob_pathname" text,
	"size_bytes" integer,
	"reason" text,
	"filled" jsonb,
	"left_unfilled" text[] DEFAULT '{}' NOT NULL,
	"signed_on" date,
	"signed_by" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_by" text,
	"archived_at" timestamp with time zone,
	CONSTRAINT "client_contract_files_kind_check" CHECK ("client_contract_files"."kind" IN ('draft', 'signed', 'override')),
	CONSTRAINT "client_contract_files_document_check" CHECK ("client_contract_files"."document" IN ('agreement', 'terms', 'appointment')),
	CONSTRAINT "client_contract_files_file_check" CHECK ("client_contract_files"."kind" = 'override' OR ("client_contract_files"."file_name" IS NOT NULL AND "client_contract_files"."blob_pathname" IS NOT NULL AND "client_contract_files"."size_bytes" IS NOT NULL)),
	CONSTRAINT "client_contract_files_signed_check" CHECK ("client_contract_files"."kind" <> 'signed' OR "client_contract_files"."signed_on" IS NOT NULL),
	CONSTRAINT "client_contract_files_override_check" CHECK ("client_contract_files"."kind" <> 'override' OR "client_contract_files"."reason" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "client_contract_files" ADD CONSTRAINT "client_contract_files_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_contract_files_client_idx" ON "client_contract_files" USING btree ("client_id");