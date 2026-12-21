CREATE TABLE "client_onboarding_forms" (
	"client_id" bigint PRIMARY KEY NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_onboarding_forms_answers_check" CHECK (jsonb_typeof("client_onboarding_forms"."answers") = 'object')
);
--> statement-breakpoint
ALTER TABLE "client_onboarding_forms" ADD CONSTRAINT "client_onboarding_forms_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;