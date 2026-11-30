# Launch note: Tasks (Codex) for the team

Status: draft, for Luke to send. Tasks stays admin only (Luke, 1 Dec 2026): it goes to people with the admin role. Chelsea and Sam K need the admin role before the pilot. Pilot from Monday 1 March 2027, everyone from Monday 22 March 2027 (P5-D1). Nothing here is switched on until Luke turns the switches on.

## The note to send

**Subject: Tasks is coming to AssembledView**

Hi all (admins),

From Monday 22 March, Tasks in AssembledView is where admins keep follow-ups for clients and campaigns. Luke, Chelsea and Sam K start using it from 1 March, so they can help if you get stuck.

What you can do in Tasks:

- **Add a task fast.** Type it in quick add with @name for who, #client and the word due with a day (for example due friday), then press Enter.
- **See your own work.** Filter to your tasks, or to one client or MBA. Filtered to one client or MBA, you also see its notes, decisions and thread.
- **Meeting follow-ups.** Actions from Fireflies meetings and AVA's suggestions wait in the Inbox. Nothing becomes a task until you accept it.
- **Notes and decisions.** Each client and MBA has notes (every version kept) and a decision log. A decision is never edited: a new one supersedes it, and both stay listed.
- **Stay in the loop.** The bell shows what changed for you, and your unread count shows beside Tasks in the sidebar. An email digest at 08:30 lists your unread items; turn it off in the bell if you don't want it.
- **Monday brief.** Follow a client's thread and you get its brief every Monday at 08:30: what changed last week, what's due this week and any pacing alerts.
- **Ask AVA for a draft.** On a task, AVA can write an update, summary or recommendation that only you see. Post it as your own comment, edited or not, or discard it.
- **One search.** Search finds tasks, notes, decisions, clients and plans, and your SharePoint files once you connect Microsoft 365.
- **On your phone.** Your task list and tasks fit your phone's browser. There is no app to install.

The first time you open Tasks, a four-step tour shows you around. The Help button on every Tasks page has the steps again.

Questions to Luke.

## Before sending (Luke)

1. Run `sql/supabase/2026-11-30_0129_codex_notes_SUPABASE.sql`, then `sql/supabase/2026-11-30_0133_codex_phase4_SUPABASE.sql`.
2. Add `Files.Read.All` as a delegated permission on the AssembledView Codex M365 Entra app, and grant admin consent if the tenant blocks user consent.
3. For training: run `sql/supabase/2026-11-30_codex_krusty_demo_seed_SUPABASE.sql` (Krusty Krab demo data).
4. On Admin > Features, first check these are already on (the switches below need them): `codex_v2`, `codex_links`, `codex_work_views`, `codex_projects`, `codex_search`, and for the Help button `in_app_help`; for SharePoint files in search, `codex_m365`. Then turn on, in this order: `codex_notes`, `codex_notifications`, then `codex_search_all`, `codex_ava_memory`, `codex_ava_drafts`, `codex_routines`, `codex_onboarding`, `codex_phone_layout`.
5. The training deck chapter draft is `/mnt/project-files/app-training/codex-chapter-draft.md` (project folder, not the repo). Add it to the deck once the switches are on.
6. Before the pilot, give Chelsea and Sam K the admin role (Admin > Users). Tasks stays admin only (`CODEX_SHADOW_ROLES`); widening it later needs C-464 first.
