# Discovery: Codex phase 1, links, capture and inbox triage

Status: approved by Luke (decision card, 29 Nov 2026). Built on claude/project-thread-8i5mps except P1-3 live chips, which wait on his choice of reads.

Roadmap: https://claude.ai/artifact/Gqq7pRQWyUawSJxe7Cczhp (phase 1 of 5). Direction from Luke, 29 Nov: build Codex out inside AssembledView to match Macro's features, clean-room (no Macro code, text, assets or schema; AGPLv3), behind Codex switches that stay off until his rollout.

## Goal

A work item links to the client, MBA, plan line, billing record or meeting it is about, and shows the live figure; anyone can capture a task from any page; and the 577 open meeting actions can be sorted quickly before launch.

## Facts (live Supabase, read only, 29 Nov 2026)

- 582 live tasks: 578 `source = 'ava'` from Fireflies meetings, 4 manual. 576 todo, 2 in progress, 4 done.
- 581 have no due date. All have a `client_id`; none has an `mba_number`.
- 377 are older than 30 days. One duplicate title pair.
- Open by assignee: Brad 131, Luke 102, Chelsea 97, Sam M 69, Alex 58, Jenny 48, Sam K 38, Gareth 21, graduate 18.
- 0 projects, comments, attachments or saved views. No `feature_switches` row for any Codex switch.
- 115 AVA proposals still waiting in the Inbox.

## Scope, in pack order

1. **Links (P1-1).** Migration 0127 `codex_links`: `from_kind` / `from_id` (task now; note, decision, thread later), `to_kind` / `to_ref` (client, mba, line, billing, meeting, task, url; m365_mail, m365_message, m365_file reserved for phase 2 with `owner_email`), `label`, `created_by_email` from the session. Unique per pair, indexed both ways, CHECKs on both kind lists, RLS on with no policies, no AVA grant. The server checks the target exists at write time (no FK, as DI-12). API: `GET/POST /api/codex/tasks/[id]/links`, `DELETE /api/codex/tasks/[id]/links/[linkId]`, `GET /api/codex/links?kind=&ref=` (backlinks). Switch `codex_links` (requires `codex_v2`, marker `0127_codex_links`). Every add and remove goes to `codex_activity` in the same transaction.
2. **Links in task detail (P1-2).** A Links section in the slide-over: add by picker (client, MBA from the client's plans, meeting from the client's notes, URL), remove, open. Lazy-loaded.
3. **Live figure chips (P1-3).** An MBA chip shows pacing status and spend to date from the existing pacing read; a billing chip shows billed against approved from the finance read. Only existing measure functions (`scripts/measure-registry.mjs`); no new money math.
4. **Capture from anywhere (P1-4).** Ctrl K "New task" on every staff page, prefilled with the page's client and MBA through the existing compose link (`buildTasksComposeHref`, C-200 containment). `c` on Tasks opens quick-add.
5. **Triage (P1-5).** A Triage view for meeting actions: grouped by assignee and meeting; select older than N days with a count first; close, reassign or set the MBA in bulk through the existing bulk route; suggested MBA from the meeting's client and date (a suggestion, never auto-set).
6. **Inbox v2 (P1-6).** One list of meeting actions, AVA suggestions, assignments and mentions with `j` / `k` / `e` keys.
7. **Client and MBA work views (P1-7).** Tasks, meetings and links for one client or MBA beside its live figures, read only outside `/tasks` (decision 3 B).

## Options considered

- **Links as columns on tasks** (more `client_id`-style columns): rejected; one task links to many things, and notes and decisions need the same.
- **One generic link table** (chosen): one table for every item kind, readable both ways.
- **A full item table** replacing `tasks` now: rejected for phase 1; too much churn across 70+ Codex routes. Notes and decisions get their own tables in phase 3 and share `codex_links`.

## Constraints honoured

- Codex lint boundary (B51): new store `lib/codex/linksRepo.ts` is a write module; nothing outside the Codex zone imports it.
- Tenant: staff only, through `requireCodexInternalAccess`; private-project tasks stay hidden (`hiddenTaskIds`, `taskVisibilityCondition`).
- Migrations authored only; Luke applies 0127 with the guarded run file.
- No client-visible surface. No AVA access to the table.
- UI from the shared design source; heavy pieces lazy-loaded (build memory).

## Effort and risk

About 3 weeks of packs, 8 to 10 commits. Risk low: links are additive and switched off; chips read existing functions only.

## Decisions for Luke

1. Approve the phase 1 build as scoped above. Recommended: yes.
2. Bulk-close rule for old meeting actions. Recommended: 30 days with no activity, the owner confirms each batch.

## Confidence

85%. It would rise with Luke's answer on the bulk-close rule and one look at the pacing read used for MBA chips (P1-3).
