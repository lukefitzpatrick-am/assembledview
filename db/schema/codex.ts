/**
 * Codex v2 (migration 0013) — Postgres-native Tasks module.
 * No FKs to clients (ETL truncate-reload collision until T6).
 * CHECK constraints live in SQL only; columns are text + TS unions here.
 */
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { mediaPlanVersions } from "./planCore"
import { publishers } from "./ported"
import { mediaPlanMasters } from "./planCore"

export type CodexTaskStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "waiting"
  | "done"
export type CodexTaskPriority = "low" | "normal" | "high"
export type CodexTaskSource = "manual" | "ava" | "template" | "recurring"
export type CodexAuthorKind = "user" | "ava"
export type CodexNoteMatchedBy =
  | "domain"
  | "keyword"
  | "manual"
  | "title"
  | "internal"
  | "publisher_domain"
  | "title_rule"
export type CodexAttributedType =
  | "client"
  | "publisher"
  | "internal"
  | "new_business"
export type CodexProposalStatus =
  | "proposed"
  | "accepted"
  | "accepted_edited"
  | "rejected"
  | "expired"
export type CodexRuleSource = "manual" | "learned"
export type CodexActorKind = "user" | "ava" | "system"
export type CodexSyncStatus = "running" | "ok" | "error"

export const clientDomains = pgTable(
  "client_domains",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" }),
    emailDomain: text("email_domain"),
  },
  (table) => [
    index("idx_client_domains_client_id").on(table.clientId),
    index("idx_client_domains_email_domain").on(table.emailDomain),
  ],
)

export const clientNotes = pgTable(
  "client_notes",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" }),
    mbaNumber: text("mba_number"),
    source: text("source"),
    title: text("title"),
    body: text("body"),
    meetingDate: timestamp("meeting_date", { withTimezone: true, mode: "string" }),
    firefliesMeetingId: text("fireflies_meeting_id"),
    participants: text("participants"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    organizerEmail: text("organizer_email"),
    matchedBy: text("matched_by"),
    /** Fireflies duration (minutes) converted to seconds. */
    durationSeconds: integer("duration_seconds"),
    transcriptUrl: text("transcript_url"),
    /** All attendee domains Assembled — kept with client_id NULL. */
    isInternal: boolean("is_internal").notNull().default(false),
    /** NULL is the unattributed queue. */
    attributedType: text("attributed_type").$type<CodexAttributedType | null>(),
    publisherId: bigint("publisher_id", { mode: "number" }).references(
      () => publishers.id,
    ),
  },
  (table) => [
    index("idx_client_notes_client_id").on(table.clientId),
    uniqueIndex("idx_client_notes_fireflies_meeting_id").on(table.firefliesMeetingId),
    index("idx_client_notes_attributed_type").on(table.attributedType),
    index("idx_client_notes_publisher_id").on(table.publisherId),
    /**
     * 0116 (Codex search, F8; B37fix). The exact expression
     * lib/codex/searchRepo.ts queries (`CLIENT_NOTES_BODY_FTS_EXPRESSION` in
     * lib/codex/search.ts): JSON keys and `\n` `\r` `\t` escapes blanked.
     * Template literal: `\\s` is `\s` and `\\\\` is `\\` in the SQL.
     */
    index("idx_client_notes_body_fts").using(
      "gin",
      sql`to_tsvector('english'::regconfig, regexp_replace(coalesce(${table.body}, ''), '"(summary|action_items)"\\s*:|\\\\[nrt]', ' ', 'g'))`,
    ),
  ],
)

export const taskTemplates = pgTable("task_templates", {
  id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
  name: text("name"),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
})

export const taskTemplateItems = pgTable(
  "task_template_items",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    templateId: bigint("template_id", { mode: "number" }),
    label: text("label"),
    sort: bigint("sort", { mode: "number" }),
  },
  (table) => [
    index("idx_task_template_items_template_id").on(table.templateId),
    foreignKey({
      columns: [table.templateId],
      foreignColumns: [taskTemplates.id],
      name: "fk_task_template_items_template",
    }).onDelete("cascade"),
  ],
)

export const tasks = pgTable(
  "tasks",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" }),
    mbaNumber: text("mba_number"),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("todo"),
    priority: text("priority").default("normal"),
    assigneeEmail: text("assignee_email"),
    assigneeName: text("assignee_name"),
    dueDate: timestamp("due_date", { withTimezone: true, mode: "string" }),
    recurringRule: text("recurring_rule"),
    templateId: bigint("template_id", { mode: "number" }),
    clientVisible: boolean("client_visible"),
    createdByEmail: text("created_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
    source: text("source").notNull().default("manual"),
    sourceNoteId: bigint("source_note_id", { mode: "number" }),
    category: text("category"),
    autoCreated: boolean("auto_created").notNull().default(false),
    avaAutoKey: text("ava_auto_key"),
    estimatedMinutes: integer("estimated_minutes"),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
    /** Help-request child → parent. NULL on ordinary tasks. */
    parentTaskId: bigint("parent_task_id", { mode: "number" }),
    helpRequestedByEmail: text("help_requested_by_email"),
    helpPriorStatus: text("help_prior_status"),
    /** Codex S1 (0118). The trigger trg_tasks_codex_s1_sync keeps due_on / due_date and completed_at right. */
    projectId: bigint("project_id", { mode: "number" }),
    sectionId: bigint("section_id", { mode: "number" }),
    taskType: text("task_type").$type<CodexTaskType>().notNull().default("task"),
    assignedByEmail: text("assigned_by_email"),
    startOn: date("start_on", { mode: "string" }),
    /** Sydney civil date of due_date (D10). Write one of the two per statement. */
    dueOn: date("due_on", { mode: "string" }),
    sortOrder: integer("sort_order"),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    customValues: jsonb("custom_values").notNull().default(sql`'{}'::jsonb`),
    createdByAutomation: boolean("created_by_automation").notNull().default(false),
  },
  (table) => [
    index("idx_tasks_client_id_status").on(table.clientId, table.status),
    index("idx_tasks_assignee_email_due_date").on(table.assigneeEmail, table.dueDate),
    index("idx_tasks_source_note_id").on(table.sourceNoteId),
    index("idx_tasks_parent_task_id").on(table.parentTaskId),
    index("idx_tasks_project_section_sort").on(table.projectId, table.sectionId, table.sortOrder),
    index("idx_tasks_section_id").on(table.sectionId),
    index("idx_tasks_assignee_email_due_on").on(table.assigneeEmail, table.dueOn),
    index("idx_tasks_assigned_by_email").on(table.assignedByEmail),
    index("idx_tasks_due_on").on(table.dueOn),
    uniqueIndex("uq_tasks_ava_auto_key")
      .on(table.avaAutoKey)
      .where(sql`${table.avaAutoKey} IS NOT NULL`),
    foreignKey({
      columns: [table.templateId],
      foreignColumns: [taskTemplates.id],
      name: "fk_tasks_template",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.sourceNoteId],
      foreignColumns: [clientNotes.id],
      name: "tasks_source_note_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.parentTaskId],
      foreignColumns: [table.id],
      name: "tasks_parent_task_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [codexProjects.id],
      name: "tasks_project_id_fkey",
    }),
    foreignKey({
      columns: [table.sectionId],
      foreignColumns: [codexSections.id],
      name: "tasks_section_id_fkey",
    }).onDelete("set null"),
  ],
)

export const taskChecklistItems = pgTable(
  "task_checklist_items",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    taskId: bigint("task_id", { mode: "number" }),
    label: text("label"),
    done: boolean("done"),
    sort: bigint("sort", { mode: "number" }),
  },
  (table) => [
    index("idx_task_checklist_items_task_id").on(table.taskId),
    foreignKey({
      columns: [table.taskId],
      foreignColumns: [tasks.id],
      name: "fk_task_checklist_items_task",
    }).onDelete("cascade"),
  ],
)

export const taskComments = pgTable(
  "task_comments",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    taskId: bigint("task_id", { mode: "number" }),
    body: text("body"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    authorEmail: text("author_email"),
    authorName: text("author_name"),
    authorKind: text("author_kind").notNull().default("user"),
    /** 0118 (B41): resolved @mentions, [{ email, name, token }]. */
    mentions: jsonb("mentions").notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [
    index("idx_task_comments_task_id").on(table.taskId),
    foreignKey({
      columns: [table.taskId],
      foreignColumns: [tasks.id],
      name: "fk_task_comments_task",
    }).onDelete("cascade"),
  ],
)

export const teamMembers = pgTable(
  "team_members",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    roleTitle: text("role_title"),
    active: boolean("active").notNull().default(true),
    capacityNotes: text("capacity_notes"),
    /** Q675 (0173): hours a week this person has for tasks; workload shows against it. */
    taskHoursPerWeek: numeric("task_hours_per_week", { precision: 4, scale: 1, mode: "number" }).notNull().default(30),
    workingStyle: text("working_style"),
    defaultClientIds: bigint("default_client_ids", { mode: "number" })
      .array()
      .notNull()
      .default(sql`'{}'::bigint[]`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    emailAliases: jsonb("email_aliases").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    auth0UserId: text("auth0_user_id").unique(),
    rosterSource: text("roster_source").default("manual"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true, mode: "string" }),
  },
)

export const avaTaskProposals = pgTable(
  "ava_task_proposals",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    sourceNoteId: bigint("source_note_id", { mode: "number" }),
    clientId: bigint("client_id", { mode: "number" }),
    proposedTitle: text("proposed_title").notNull(),
    proposedDescription: text("proposed_description"),
    proposedCategory: text("proposed_category"),
    proposedDueDate: timestamp("proposed_due_date", {
      withTimezone: true,
      mode: "string",
    }),
    proposedAssigneeEmail: text("proposed_assignee_email"),
    proposedMbaNumber: text("proposed_mba_number"),
    avaConfidence: numeric("ava_confidence", { precision: 4, scale: 3 }),
    avaRationale: text("ava_rationale"),
    status: text("status").notNull().default("proposed"),
    decidedByEmail: text("decided_by_email"),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "string" }),
    createdTaskId: bigint("created_task_id", { mode: "number" }),
    decisionDiff: jsonb("decision_diff"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_ava_task_proposals_status_created").on(table.status, table.createdAt),
    index("idx_ava_task_proposals_client").on(table.clientId),
    index("idx_ava_task_proposals_mba")
      .on(table.proposedMbaNumber)
      .where(sql`${table.proposedMbaNumber} IS NOT NULL`),
    foreignKey({
      columns: [table.sourceNoteId],
      foreignColumns: [clientNotes.id],
      name: "ava_task_proposals_source_note_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.createdTaskId],
      foreignColumns: [tasks.id],
      name: "ava_task_proposals_created_task_id_fkey",
    }).onDelete("set null"),
  ],
)

export const assignmentRules = pgTable(
  "assignment_rules",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" }),
    category: text("category").notNull(),
    assigneeEmail: text("assignee_email").notNull(),
    source: text("source").notNull().default("manual"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_assignment_rules_scope")
      .on(sql`COALESCE(${table.clientId}, 0)`, table.category)
      .where(sql`${table.active}`),
  ],
)

export const codexActivity = pgTable(
  "codex_activity",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: bigint("entity_id", { mode: "number" }).notNull(),
    actorEmail: text("actor_email"),
    actorKind: text("actor_kind").notNull().default("user"),
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_codex_activity_entity").on(
      table.entityType,
      table.entityId,
      table.createdAt
    ),
  ],
)

export const firefliesSyncState = pgTable("fireflies_sync_state", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  runStartedAt: timestamp("run_started_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  runFinishedAt: timestamp("run_finished_at", { withTimezone: true, mode: "string" }),
  cursorFrom: timestamp("cursor_from", { withTimezone: true, mode: "string" }),
  meetingsSeen: integer("meetings_seen").notNull().default(0),
  notesCreated: integer("notes_created").notNull().default(0),
  notesSkipped: integer("notes_skipped").notNull().default(0),
  unmatched: integer("unmatched").notNull().default(0),
  status: text("status").notNull().default("running"),
  error: text("error"),
})

/**
 * Codex saved views (migration 0117, F8; plan section 10, exactly). A named
 * set of list or board filters. Owner renames and deletes; `shared` views are
 * readable by all staff. `filters` holds the /tasks query string as an object
 * (lib/codex/savedViews.ts). RLS on, no ava_readonly grant. Not selected until
 * the marker 0117_codex_saved_views exists (lib/codex/savedViewsRepo.ts).
 */
export const codexSavedViews = pgTable("codex_saved_views", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  name: text("name").notNull(),
  screen: text("screen").notNull(),
  lens: text("lens").notNull(),
  filters: jsonb("filters").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  layout: text("layout"),
  groupBy: text("group_by"),
  shared: boolean("shared").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
})

/*
 * Codex S1 (migration 0118, B38; plan section 10 S1). Ten new tables, all
 * RLS on with no policies and no ava_readonly grant, no FK to clients (DI-12).
 * Read only once the marker 0118_codex_s1_projects exists
 * (lib/codex/projectsRepo.ts), so these mirrors deploy in any order.
 *
 * The ten tasks columns and task_comments.mentions are mirrored on tasks
 * and taskComments above (0118 applied 29 Nov 2026, C-210).
 */
export type CodexProjectKind = "campaign" | "retainer" | "onboarding" | "pitch" | "internal" | "ops"
export type CodexProjectStatus = "active" | "on_hold" | "closed"
export type CodexSectionStatusCategory = "todo" | "in_progress" | "waiting" | "done"
export type CodexTaskType = "task" | "subtask" | "help" | "milestone" | "approval"
export type CodexCustomFieldType = "single_select" | "multi_select" | "text" | "date"

export const codexProjects = pgTable(
  "codex_projects",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    kind: text("kind").$type<CodexProjectKind>().notNull(),
    clientId: bigint("client_id", { mode: "number" }),
    mbaNumber: text("mba_number"),
    name: text("name").notNull(),
    ownerEmail: text("owner_email"),
    isPrivate: boolean("is_private").notNull().default(false),
    /** The SEO-style linked progress field (codex_custom_fields, set null on delete). */
    progressFieldId: bigint("progress_field_id", { mode: "number" }),
    status: text("status").$type<CodexProjectStatus>().notNull().default("active"),
    startOn: date("start_on", { mode: "string" }),
    dueOn: date("due_on", { mode: "string" }),
    teamsChannelId: text("teams_channel_id"),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    uniqueIndex("uq_codex_projects_mba")
      .on(table.mbaNumber)
      .where(sql`${table.mbaNumber} IS NOT NULL AND ${table.deletedAt} IS NULL`),
    foreignKey({
      columns: [table.progressFieldId],
      foreignColumns: [codexCustomFields.id],
      name: "codex_projects_progress_field_id_fkey",
    }).onDelete("set null"),
  ],
)

export const codexProjectMembers = pgTable(
  "codex_project_members",
  {
    projectId: bigint("project_id", { mode: "number" })
      .notNull()
      .references(() => codexProjects.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.email] }),
    index("idx_codex_project_members_email").on(table.email),
  ],
)

export const codexSections = pgTable(
  "codex_sections",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    projectId: bigint("project_id", { mode: "number" })
      .notNull()
      .references(() => codexProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    collapsedDefault: boolean("collapsed_default").notNull().default(false),
    statusCategory: text("status_category").$type<CodexSectionStatusCategory>().notNull().default("todo"),
  },
  (table) => [index("idx_codex_sections_project_sort").on(table.projectId, table.sortOrder)],
)

export const codexCustomFields = pgTable(
  "codex_custom_fields",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    projectId: bigint("project_id", { mode: "number" }).references(() => codexProjects.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    fieldType: text("field_type").$type<CodexCustomFieldType>().notNull(),
    options: jsonb("options"),
    doneOption: text("done_option"),
  },
  (table) => [index("idx_codex_custom_fields_project").on(table.projectId)],
)

export const taskFollowers = pgTable(
  "task_followers",
  {
    taskId: bigint("task_id", { mode: "number" })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    reason: text("reason"),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.email] }),
    index("idx_task_followers_email").on(table.email),
  ],
)

export const taskAttachments = pgTable(
  "task_attachments",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    taskId: bigint("task_id", { mode: "number" })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"blob" | "link">().notNull(),
    name: text("name").notNull(),
    blobPathname: text("blob_pathname"),
    url: text("url"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    uploadedByEmail: text("uploaded_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_task_attachments_task_id").on(table.taskId)],
)

export const codexBoardConfigs = pgTable(
  "codex_board_configs",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scope: text("scope").notNull(),
    ownerEmail: text("owner_email"),
    groupBy: text("group_by").notNull(),
    swimlaneBy: text("swimlane_by"),
    cardFields: jsonb("card_fields").$type<Array<{ key: string; show: boolean }>>().notNull().default(sql`'[]'::jsonb`),
    hideCompleted: boolean("hide_completed").notNull().default(true),
    wipLimits: jsonb("wip_limits").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_codex_board_configs_scope_owner").on(table.scope, table.ownerEmail)],
)

export const codexNotifications = pgTable(
  "codex_notifications",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    recipientEmail: text("recipient_email").notNull(),
    kind: text("kind").notNull(),
    taskId: bigint("task_id", { mode: "number" }).references(() => tasks.id, { onDelete: "cascade" }),
    actorEmail: text("actor_email"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true, mode: "string" }),
    teamsSentAt: timestamp("teams_sent_at", { withTimezone: true, mode: "string" }),
    emailDigestAt: timestamp("email_digest_at", { withTimezone: true, mode: "string" }),
    /** 0129: a notification about a note or a thread instead of a task (task_id NULL). 0179: client = an ending-soon notice. */
    targetKind: text("target_kind").$type<"note" | "thread" | "brief" | "work_status" | "client">(),
    targetRef: text("target_ref"),
    /** 0139: a plan notice's campaign (task_id NULL); null on task notices. */
    mbaNumber: text("mba_number").references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    /** 0139: the plan version a plan notice is about. */
    versionNumber: integer("version_number"),
  },
  (table) => [
    index("idx_codex_notifications_recipient_read").on(table.recipientEmail, table.readAt),
    index("idx_codex_notifications_task_id").on(table.taskId),
    check(
      "codex_notifications_target_check",
      sql`(${table.targetKind} IS NULL AND ${table.targetRef} IS NULL) OR (${table.targetKind} IN ('note', 'thread', 'brief', 'work_status', 'client') AND ${table.targetRef} IS NOT NULL AND length(${table.targetRef}) BETWEEN 1 AND 100)`,
    ),
    index("codex_notifications_mba_number_idx").on(table.mbaNumber),
    check("codex_notifications_version_number_check", sql`${table.versionNumber} IS NULL OR ${table.versionNumber} >= 1`),
  ],
)

export const codexNotificationPrefs = pgTable("codex_notification_prefs", {
  email: text("email").primaryKey(),
  prefs: jsonb("prefs").notNull().default(sql`'{}'::jsonb`),
  quietStart: time("quiet_start").default("18:00"),
  quietEnd: time("quiet_end").default("08:00"),
})

export const codexUserPrefs = pgTable("codex_user_prefs", {
  email: text("email").primaryKey(),
  defaultLens: text("default_lens").$type<"plan" | "flow">().notNull().default("plan"),
  calendarFeedTokenHash: text("calendar_feed_token_hash"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
})

/*
 * Codex links (migration 0127, roadmap phase 1). A work item (from_kind /
 * from_id) linked to an app entity, a URL or (phase 2) a Microsoft 365
 * object (to_kind / to_ref). No FK: lib/codex/linksRepo.ts checks the
 * target at write time. Read only behind the switch codex_links, which
 * needs marker 0127_codex_links, so this mirror deploys in any order.
 */
export const codexLinks = pgTable(
  "codex_links",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    fromKind: text("from_kind").notNull(),
    fromId: bigint("from_id", { mode: "number" }).notNull(),
    toKind: text("to_kind").notNull(),
    toRef: text("to_ref").notNull(),
    label: text("label"),
    ownerEmail: text("owner_email"),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("codex_links_from_kind_check", sql`${table.fromKind} IN ('task', 'note', 'decision', 'thread')`),
    check(
      "codex_links_to_kind_check",
      sql`${table.toKind} IN ('client', 'mba', 'line', 'billing', 'meeting', 'task', 'url', 'm365_mail', 'm365_message', 'm365_file')`,
    ),
    check("codex_links_to_ref_check", sql`length(${table.toRef}) BETWEEN 1 AND 2000`),
    check("codex_links_label_check", sql`${table.label} IS NULL OR length(${table.label}) <= 300`),
    check("codex_links_owner_check", sql`(${table.toKind} LIKE 'm365\\_%') = (${table.ownerEmail} IS NOT NULL)`),
    unique("codex_links_pair_unique").on(table.fromKind, table.fromId, table.toKind, table.toRef),
    index("idx_codex_links_target").on(table.toKind, table.toRef),
  ],
)

/**
 * Codex phase 2 (0128, AUTHOR ONLY): one row per person who connected
 * Microsoft 365. Read only behind the switch codex_m365 (marker
 * 0128_codex_m365). The refresh token is AES-256-GCM (lib/m365/tokenCrypto.ts).
 */
export const codexM365Connections = pgTable(
  "codex_m365_connections",
  {
    ownerEmail: text("owner_email").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    msUserId: text("ms_user_id").notNull(),
    msAccount: text("ms_account").notNull(),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    tokenIv: text("token_iv").notNull(),
    keyVersion: smallint("key_version").notNull(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check(
      "codex_m365_owner_lower_check",
      sql`${table.ownerEmail} = lower(${table.ownerEmail}) AND length(${table.ownerEmail}) BETWEEN 3 AND 320`,
    ),
    check("codex_m365_key_version_check", sql`${table.keyVersion} >= 1`),
    check(
      "codex_m365_token_check",
      sql`length(${table.refreshTokenEnc}) BETWEEN 16 AND 16000 AND length(${table.tokenIv}) BETWEEN 8 AND 64`,
    ),
  ],
)

/** Codex phase 3 (0129, AUTHOR ONLY): what notes, decisions and threads belong to. */
export type CodexScopeKind = "client" | "mba"

/**
 * Codex phase 3 (0129): a note or brief on one client (scope_ref the client
 * id) or MBA (scope_ref the MBA number, lower case). The body lives in
 * codex_note_versions. One editor at a time (lock_email, lock_until).
 * Read only behind the switch codex_notes (marker 0129_codex_notes).
 */
export const codexNotes = pgTable(
  "codex_notes",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeKind: text("scope_kind").$type<CodexScopeKind>().notNull(),
    scopeRef: text("scope_ref").notNull(),
    title: text("title").notNull(),
    ownerEmail: text("owner_email").notNull(),
    currentVersion: integer("current_version").notNull().default(1),
    lockEmail: text("lock_email"),
    lockUntil: timestamp("lock_until", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("codex_notes_scope_check", sql`(${table.scopeKind} = 'client' AND ${table.scopeRef} ~ '^[1-9][0-9]{0,18}$') OR (${table.scopeKind} = 'mba' AND ${table.scopeRef} = lower(${table.scopeRef}) AND length(${table.scopeRef}) BETWEEN 1 AND 64)`),
    check("codex_notes_title_check", sql`length(btrim(${table.title})) BETWEEN 1 AND 200`),
    check("codex_notes_version_check", sql`${table.currentVersion} >= 1`),
    check("codex_notes_lock_check", sql`(${table.lockEmail} IS NULL) = (${table.lockUntil} IS NULL)`),
    index("idx_codex_notes_scope").on(table.scopeKind, table.scopeRef, table.updatedAt.desc()),
  ],
)

/** Codex phase 3 (0129): every save of a note. Never updated or deleted (trigger codex_note_versions_no_change). */
export const codexNoteVersions = pgTable(
  "codex_note_versions",
  {
    noteId: bigint("note_id", { mode: "number" })
      .notNull()
      .references(() => codexNotes.id),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    savedByEmail: text("saved_by_email").notNull(),
    savedAt: timestamp("saved_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "codex_note_versions_pkey", columns: [table.noteId, table.version] }),
    check("codex_note_versions_version_check", sql`${table.version} >= 1`),
    check("codex_note_versions_title_check", sql`length(btrim(${table.title})) BETWEEN 1 AND 200`),
    check("codex_note_versions_body_check", sql`length(${table.body}) <= 100000`),
    /** 0133: Codex search (lib/codex/scopeSearch.ts) uses this exact expression. */
    index("idx_codex_note_versions_fts").using("gin", sql`to_tsvector('english'::regconfig, ${table.title} || ' ' || ${table.body})`),
  ],
)

/** Codex phase 3 (0129): comments on a note, shaped like task_comments. */
export const codexNoteComments = pgTable(
  "codex_note_comments",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    noteId: bigint("note_id", { mode: "number" })
      .notNull()
      .references(() => codexNotes.id),
    body: text("body").notNull(),
    authorEmail: text("author_email").notNull(),
    authorName: text("author_name"),
    mentions: jsonb("mentions").notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("codex_note_comments_body_check", sql`length(btrim(${table.body})) BETWEEN 1 AND 10000`),
    check("codex_note_comments_mentions_check", sql`jsonb_typeof(${table.mentions}) = 'array'`),
    index("idx_codex_note_comments_note").on(table.noteId, table.createdAt),
  ],
)

/**
 * Codex phase 3 (0129): a decision on one client or MBA. Never updated or
 * deleted (trigger codex_decisions_no_change). A later decision supersedes
 * one through supersedes_id (at most one successor each).
 */
export const codexDecisions = pgTable(
  "codex_decisions",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeKind: text("scope_kind").$type<CodexScopeKind>().notNull(),
    scopeRef: text("scope_ref").notNull(),
    question: text("question").notNull(),
    options: jsonb("options").notNull().default(sql`'[]'::jsonb`),
    choice: text("choice").notNull(),
    rationale: text("rationale"),
    decidedByEmail: text("decided_by_email").notNull(),
    decidedOn: date("decided_on", { mode: "string" }).notNull(),
    planVersionId: bigint("plan_version_id", { mode: "number" }).references(() => mediaPlanVersions.id),
    supersedesId: bigint("supersedes_id", { mode: "number" }),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({ columns: [table.supersedesId], foreignColumns: [table.id], name: "codex_decisions_supersedes_id_fkey" }),
    check("codex_decisions_scope_check", sql`(${table.scopeKind} = 'client' AND ${table.scopeRef} ~ '^[1-9][0-9]{0,18}$') OR (${table.scopeKind} = 'mba' AND ${table.scopeRef} = lower(${table.scopeRef}) AND length(${table.scopeRef}) BETWEEN 1 AND 64)`),
    check("codex_decisions_question_check", sql`length(btrim(${table.question})) BETWEEN 1 AND 500`),
    check("codex_decisions_choice_check", sql`length(btrim(${table.choice})) BETWEEN 1 AND 500`),
    check("codex_decisions_rationale_check", sql`${table.rationale} IS NULL OR length(${table.rationale}) <= 4000`),
    check("codex_decisions_options_check", sql`jsonb_typeof(${table.options}) = 'array' AND jsonb_array_length(${table.options}) <= 10`),
    check("codex_decisions_not_self", sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`),
    unique("codex_decisions_supersedes_unique").on(table.supersedesId),
    index("idx_codex_decisions_scope").on(table.scopeKind, table.scopeRef, table.decidedOn.desc()),
    /** 0133: Codex search uses this exact expression. */
    index("idx_codex_decisions_fts").using("gin", sql`to_tsvector('english'::regconfig, ${table.question} || ' ' || ${table.choice} || ' ' || coalesce(${table.rationale}, ''))`),
  ],
)

/** Codex phase 3 (0129): the one discussion thread per client or MBA. */
export const codexThreadMessages = pgTable(
  "codex_thread_messages",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeKind: text("scope_kind").$type<CodexScopeKind>().notNull(),
    scopeRef: text("scope_ref").notNull(),
    body: text("body").notNull(),
    mentions: jsonb("mentions").notNull().default(sql`'[]'::jsonb`),
    authorEmail: text("author_email").notNull(),
    authorName: text("author_name"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true, mode: "string" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("codex_thread_messages_scope_check", sql`(${table.scopeKind} = 'client' AND ${table.scopeRef} ~ '^[1-9][0-9]{0,18}$') OR (${table.scopeKind} = 'mba' AND ${table.scopeRef} = lower(${table.scopeRef}) AND length(${table.scopeRef}) BETWEEN 1 AND 64)`),
    check("codex_thread_messages_body_check", sql`length(btrim(${table.body})) BETWEEN 1 AND 10000`),
    check("codex_thread_messages_mentions_check", sql`jsonb_typeof(${table.mentions}) = 'array'`),
    index("idx_codex_thread_messages_scope").on(table.scopeKind, table.scopeRef, table.createdAt.desc()),
    /** 0133: Codex search uses this exact expression. */
    index("idx_codex_thread_messages_fts").using("gin", sql`to_tsvector('english'::regconfig, ${table.body})`),
  ],
)

/** Codex phase 3 (0129): who follows a client or MBA thread. */
export const codexThreadFollowers = pgTable(
  "codex_thread_followers",
  {
    scopeKind: text("scope_kind").$type<CodexScopeKind>().notNull(),
    scopeRef: text("scope_ref").notNull(),
    email: text("email").notNull(),
    reason: text("reason").$type<"manual" | "posted" | "mentioned" | "unfollowed">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "codex_thread_followers_pkey", columns: [table.scopeKind, table.scopeRef, table.email] }),
    check("codex_thread_followers_scope_check", sql`${table.scopeKind} IN ('client', 'mba')`),
    check("codex_thread_followers_email_check", sql`${table.email} = lower(${table.email}) AND length(${table.email}) BETWEEN 3 AND 320`),
    check("codex_thread_followers_reason_check", sql`${table.reason} IN ('manual', 'posted', 'mentioned', 'unfollowed')`),
  ],
)

/**
 * Codex phase 4 (0133): one row per AVA call made by Codex (an Ask AVA draft
 * or a Monday brief summary), for the monthly cap. Cost in micro US dollars.
 */
export const codexAvaUsage = pgTable(
  "codex_ava_usage",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    kind: text("kind").$type<"draft" | "brief">().notNull(),
    actorEmail: text("actor_email"),
    ref: text("ref").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("codex_ava_usage_kind_check", sql`${table.kind} IN ('draft', 'brief')`),
    check("codex_ava_usage_ref_check", sql`length(${table.ref}) BETWEEN 1 AND 100`),
    check("codex_ava_usage_cost_check", sql`${table.costMicroUsd} >= 0`),
    index("idx_codex_ava_usage_created").on(table.createdAt),
  ],
)

/** Codex phase 4 (0133): the Monday client brief, one per client per week. */
export const codexBriefs = pgTable(
  "codex_briefs",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeKind: text("scope_kind").$type<"client">().notNull(),
    scopeRef: text("scope_ref").notNull(),
    weekOf: date("week_of", { mode: "string" }).notNull(),
    body: text("body").notNull(),
    summary: text("summary"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("codex_briefs_scope_check", sql`${table.scopeKind} = 'client' AND ${table.scopeRef} ~ '^[1-9][0-9]{0,18}$'`),
    check("codex_briefs_body_check", sql`length(${table.body}) BETWEEN 1 AND 20000`),
    check("codex_briefs_summary_check", sql`${table.summary} IS NULL OR length(${table.summary}) <= 2000`),
    unique("codex_briefs_week_unique").on(table.scopeKind, table.scopeRef, table.weekOf),
  ],
)
