CREATE TABLE "finance_reconciliation_signoffs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "finance_reconciliation_signoffs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"client_id" bigint NOT NULL,
	"from_month" date NOT NULL,
	"through_month" date NOT NULL,
	"role" text NOT NULL,
	"signed_by_email" text NOT NULL,
	"signed_by_name" text,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"booked_cents" bigint NOT NULL,
	"billed_cents" bigint NOT NULL,
	CONSTRAINT "finance_reconciliation_signoffs_role_check" CHECK ("finance_reconciliation_signoffs"."role" IN ('owner', 'finance_lead')),
	CONSTRAINT "finance_reconciliation_signoffs_months_check" CHECK (EXTRACT(DAY FROM "finance_reconciliation_signoffs"."from_month") = 1 AND EXTRACT(DAY FROM "finance_reconciliation_signoffs"."through_month") = 1 AND "finance_reconciliation_signoffs"."from_month" <= "finance_reconciliation_signoffs"."through_month"),
	CONSTRAINT "finance_reconciliation_signoffs_email_check" CHECK ("finance_reconciliation_signoffs"."signed_by_email" = lower(btrim("finance_reconciliation_signoffs"."signed_by_email")) AND char_length("finance_reconciliation_signoffs"."signed_by_email") BETWEEN 3 AND 320)
);
--> statement-breakpoint
ALTER TABLE "finance_reconciliation_signoffs" ADD CONSTRAINT "finance_reconciliation_signoffs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_reconciliation_signoffs_once_uq" ON "finance_reconciliation_signoffs" USING btree ("through_month","client_id","role");