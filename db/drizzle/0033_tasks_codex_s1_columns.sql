ALTER TABLE "task_comments" ADD COLUMN "mentions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "project_id" bigint;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "section_id" bigint;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "task_type" text DEFAULT 'task' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "assigned_by_email" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "start_on" date;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "due_on" date;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "sort_order" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "custom_values" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "created_by_automation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."codex_projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "public"."codex_sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_tasks_project_section_sort" ON "tasks" USING btree ("project_id","section_id","sort_order");--> statement-breakpoint
CREATE INDEX "idx_tasks_section_id" ON "tasks" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "idx_tasks_assignee_email_due_on" ON "tasks" USING btree ("assignee_email","due_on");--> statement-breakpoint
CREATE INDEX "idx_tasks_assigned_by_email" ON "tasks" USING btree ("assigned_by_email");--> statement-breakpoint
CREATE INDEX "idx_tasks_due_on" ON "tasks" USING btree ("due_on");