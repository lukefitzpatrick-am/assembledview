# Discovery: Codex phase 3, notes, decisions and client threads

Status: approved 30 Nov 2026 (Luke: yes to all recommended, P3-D1 to P3-D4 and the build). Building on `claude/project-thread-8i5mps`. Migration 0129 is authored only until Luke gives a named go for the live run.

Roadmap: https://claude.ai/artifact/Gqq7pRQWyUawSJxe7Cczhp (phase 3 of 5). Phase 2 is built and reviewed: `DISCOVERY-codex-phase2-m365-2026-11-29.md`, branch `claude/project-thread-8i5mps`, commits `123f404..85880c1`. Clean-room as before: no Macro code, text, assets or schema. Everything sits behind a new switch that stays off.

## Goal

Working notes, briefs and decisions live next to the client and MBA they are about, link to live figures, and keep every version. The team discusses a client or MBA in one thread on its work view instead of scattered task comments.

## Facts (repo, 30 Nov 2026)

- `task_comments` already stores comments with server-parsed @mentions (`lib/codex/mentions.ts`, `resolveRosterMention`, aliases behind `codex_roster_aliases`). Followers and notifications exist (`task_followers`, `codex_notifications`, the 08:30 digest), all behind `codex_projects` and `codex_notifications`.
- `codex_links` (0127, applied) already links a task to clients, MBAs, plan lines, billing records, meetings, tasks, URLs and Microsoft 365 items. `from_kind` already allows `note`, `decision` and `thread`, so links need no new table.
- The client and MBA work view (P1-7) shows plans, meetings and linked tasks on Tasks, the plan form and Client Hub. It is the natural home for notes, decisions and the thread.
- `react-markdown` 10 is installed and already renders comment bodies (`components/tasks/CommentBody.tsx`). No rich-text editor is installed.
- Migration 0129 is Codex's. AVA owns 0130 to 0132.
- Plans keep every version as the audit trail (`media_plan_versions`), and `approved_slice` is frozen at publish.

## Scope

1. **Notes (P3-1).**
   - A note has a title, a markdown body, an owner, and a client or MBA it belongs to.
   - It is edited in a plain markdown text box with a preview tab. This uses the installed `react-markdown`, so there is no new editor dependency, and it is lazy-loaded.
   - Every save is a new version. The note shows its history, and any version can be viewed. Restoring a version makes a new version.
   - One editor at a time. Opening the editor takes a 2-minute lock that renews while the person types. Others see "Sam is editing". A save from a stale version is refused with "Reload to see Sam's changes".
   - @mentions of people work as in comments and notify them. `@MBA` or `@client` adds a link, and the note shows the same live chips as the work view (pacing on demand).
   - Comments on a note reuse the task comment rules.
2. **Templates (P3-2).** Three starting bodies: campaign brief, wrap report and client call notes. They are plain markdown kept in code, with no table and no editor.
3. **Decisions (P3-3).**
   - A decision records the question, the options, the choice, who decided, why, and the date.
   - It links to the MBA, and optionally to the plan version it changed.
   - It is never edited after it is saved. A later decision can supersede it, and both show, with the old one marked superseded. This matches "keep every plan version".
   - Decisions show on the MBA and client work view.
4. **Threads (P3-4).**
   - One discussion thread per client and per MBA, on its work view.
   - Messages are markdown with mentions and links, and the thread can be followed. They are edited or deleted only by their author, and the activity log keeps the change.
   - Mirroring to Teams is not in this phase. Phase 2 built no Teams webhook (Luke chose link-only Teams), so this waits for the phase 5 Teams option.
5. **Work view.** The card gains Notes, Decisions and Thread sections, each loaded on demand, everywhere the work view shows (Tasks, the plan rail and Client Hub, admins only outside Tasks).
6. **Switch `codex_notes`** (requires `codex_v2` and `codex_links`, marker `0129_codex_notes`). Off: no sections, every route returns 404, and nothing reads the tables.

## Data (migration 0129, authored only)

- `codex_notes`: `id`, `client_id` or `mba_number` (exactly one), `title`, `owner_email`, `current_version` int, `lock_email`, `lock_until`, `created_at`, `updated_at`, `deleted_at`.
- `codex_note_versions`: `note_id`, `version` int, `body` text (up to 100 kB), `title`, `saved_by_email`, `saved_at`. Unique (`note_id`, `version`). Never updated or deleted.
- `codex_decisions`: `id`, `client_id` or `mba_number`, `question`, `options` jsonb (up to 10 short strings), `choice`, `rationale`, `decided_by_email`, `decided_on` date, `plan_version_id` (nullable), `supersedes_id` (nullable), `created_by_email`, `created_at`. No update path in the app.
- `codex_thread_messages`: `id`, `scope_kind` (`client` or `mba`), `scope_ref`, `body`, `mentions` jsonb, `author_email`, `created_at`, `edited_at`, `deleted_at`. The "thread" is the scope, so no thread table is needed.
- Comments on notes: a `codex_note_comments` table shaped like `task_comments` (recommended), rather than widening `task_comments` to non-task parents.
- All tables have RLS on, no policies and no `ava_readonly` grant. AVA reads notes in phase 4 only through a purpose tool. A migration marker guards the migration.

## Routes

Every route uses `codexFlagGuard`, then `codex_notes`, then `requireCodexInternalAccess` inline.

- `GET` and `POST /api/codex/notes?kind=&ref=`: list, or create from a blank or template body.
- `GET /api/codex/notes/[id]`, including versions. `PUT` saves a new version (requires the version it was based on and holding the lock). `POST .../lock` takes or renews the lock. `DELETE` soft-deletes (owner or admin).
- `GET` and `POST /api/codex/decisions?kind=&ref=`: there is no `PATCH`. A `supersedes` field marks the earlier decision superseded.
- `GET` and `POST /api/codex/threads?kind=&ref=`, plus `PATCH` and `DELETE /api/codex/threads/messages/[id]` (author only).
- Mentions are parsed on the server, and notifications reuse `codex_notifications` when `codex_notifications` is on.

## Options considered

- **A rich-text editor (TipTap, Lexical).** Not now. It is a large new dependency and a stored-format decision. Markdown with a preview matches comments, stays diffable across versions and can be upgraded later.
- **Live co-editing.** Not at launch (roadmap D5). It needs an always-on connection server, and hosted ones would send note text out of Sydney.
- **Notes as tasks with a long description.** Rejected. There is no versioning, and they would clutter the task list and triage.
- **Threads in Teams only.** That is Luke's D3 choice. This plan follows the roadmap's recommendation: threads in Codex, with the Teams mirror later.

## Effort and risk

- **Effort:** about 3 weeks, 6 to 8 commits: 0129 and the notes store, then the note UI and versions, then decisions, then threads, then the work view sections.
- **Risk:** medium. The editor and lock are the new code. The data is additive and empty, and the feature is hidden behind a switch.

## Decisions for Luke

1. **P3-D1. Where do documents live?** (Roadmap D2.) Recommended: short notes, briefs and decisions in Codex, with long files staying in SharePoint as linked items.
2. **P3-D2. Codex threads or Teams only?** (Roadmap D3.) Recommended: one thread per client and MBA in Codex, with mirroring to Teams later.
3. **P3-D3. Can a decision be edited after it is saved?** Recommended: no. A new decision supersedes it, and both stay visible.
4. **P3-D4. Note editing at launch.** Recommended: one editor at a time, with every save kept as a version. Live co-editing comes later if asked for.

## Confidence

85%. It would rise with Luke's answers above and a look at how the team writes briefs today (one real brief or wrap report as a template).

## Build notes

- Every new row is scoped by `scope_kind` (`client` or `mba`) and `scope_ref` (the client id, or the MBA number in lower case), the same pair the work view uses, instead of separate `client_id` and `mba_number` columns. Decisions can sit on a client as well as an MBA.
- Note versions and decisions are protected by a database trigger as well as the app, so "never edited" holds even for a hand-run SQL update.
- Thread followers get their own table (`codex_thread_followers`). `codex_notifications` gains `target_kind` and `target_ref` so a mention in a note, a note comment or a thread message can notify without a task.
