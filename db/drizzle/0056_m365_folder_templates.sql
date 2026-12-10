CREATE TABLE "m365_folder_templates" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m365_folder_templates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"folders" text[] NOT NULL,
	"created_by_email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "m365_folder_templates_kind_check" CHECK ("m365_folder_templates"."kind" IN ('campaign')),
	CONSTRAINT "m365_folder_templates_folders_check" CHECK (cardinality("m365_folder_templates"."folders") BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE INDEX "m365_folder_templates_kind_idx" ON "m365_folder_templates" USING btree ("kind","id" DESC NULLS LAST);