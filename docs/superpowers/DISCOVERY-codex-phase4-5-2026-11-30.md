# Discovery: Codex phases 4 and 5 (AVA across Codex, one search, rollout polish)

Status: read-only discovery, waiting on Luke's answers to P4-D1 to P4-D6 and P5-D1 to P5-D4. Nothing in these phases is built until he approves.
Date: 30 Nov 2026. Roadmap: https://claude.ai/artifact/Gqq7pRQWyUawSJxe7Cczhp (phases 4 and 5 of 5). Repo read at 49e139f (phase 3 done).
Confidence in this plan: 80%. Effort is estimated from the code.

## What changed since the roadmap

The AVA thread now owns several things that the Codex roadmap listed under phase 4. Codex must not build them a second time:

| Roadmap phase 4 item | Who has it now | State |
| --- | --- | --- |
| The evidence block on every AVA answer | AVA roadmap 1.3 | Planned in the AVA thread |
| AVA creates tasks from chat, confirmed first | AVA 2.3, `ava_task_proposals` | Built on claude/project-thread-g0mvsy |
| Daily priorities brief per person | AVA 2.4 and 1.10 (`listMyOpenTasksDue` from Codex) | Partly built |
| Meeting actions per person | AVA 4.5 | Planned |
| Month-end ready to send | AVA 1.9 helper | Built behind `ava_helpers` |

So Codex phase 4 is four pieces that only Codex can do. Phase 5 is unchanged.

## Phase 4: AVA in Codex, and one search

### 4.1 Ask AVA for a draft on a task
- A task gets an "Ask AVA" button. AVA reads the task, its links (client, MBA, plan line, meeting) and the figures behind them through its existing read tools.
- It writes a draft update, summary or recommendation, with the evidence block.
- The draft shows as an "AVA draft" comment, visible only to the person who asked. They press Post (it becomes their comment, edited or not) or Discard.
- Nothing else is written. No plan, billing or task field changes.
- It reuses AVA's agent loop (`lib/ava/agentLoop.ts`) and its read tools. No new model calls outside AVA.
- Effort M, risk medium (injection from meeting text: the taint rule applies, and AVA has no write tool here anyway).

### 4.2 Team memory: AVA reads Codex notes and decisions for a client
- A new read tool, `get_client_codex_context`, returns for one client and its MBAs:
  - the decisions in force;
  - note titles, with each body on request;
  - the open tasks AVA may see.
- It respects the person's task visibility (C-211).
- Thread messages are left out (chat, not record).
- Today AVA's client memory is `client_brain` (`getClientBrain.ts`). This adds Codex, not a replacement.
- Effort S, risk low.

### 4.3 Routines
- These are scheduled briefs on the existing cron set (`vercel.json` already runs `codex-recurring` and `codex-notifications`).
- First routine: a Monday client brief per client. It covers what changed last week (notes, decisions, closed tasks), what is due this week, and pacing alerts from the existing pacing function.
- It arrives as a bell item and in the 08:30 email digest.
- The brief is built from app data first, and AVA writes the three-line summary at the top.
- Effort M, risk low.

### 4.4 One search from Ctrl K
- Codex search (`codex_search`) today finds tasks, Inbox items and meetings.
- Phase 4 adds:
  - notes, decisions and thread messages;
  - clients, MBAs and plans by number and name;
  - billing records (admins only, as billing is today);
  - SharePoint files for people who connected Microsoft 365.
- Each group is trimmed to what the person may open.
- Effort M, risk low to medium (the SharePoint search goes through the phase 2 Microsoft token, same rules).

**Data.** One migration with full-text indexes on note bodies and thread messages (Postgres expression GIN, like 0116). The number comes from the coordinator, because 0130 and 0131 are taken. No new tables, unless P4-D2 picks stored drafts (one small table).

### Decisions for Luke (phase 4)
- **P4-D1. Does Codex phase 4 drop the items the AVA thread now owns?** Those are the evidence block, task proposals, the daily brief, meeting actions and month-end. Recommended: yes. Codex builds 4.1 to 4.4 only and reuses AVA's pieces.
- **P4-D2. How does AVA work on a task?** Recommended: an "Ask AVA for a draft" button. The draft is seen only by the person who asked until they post it. The alternative is assigning a task to AVA so it works in the background, which needs a job queue and a bot user. That is more to build and harder to stop.
- **P4-D3. When AVA reads Codex notes and decisions, does that count as untrusted text?** Recommended: yes. Notes can hold pasted client email, so reading them switches off AVA's write tools for the rest of that chat, like client files (C-372).
- **P4-D4. Which routine runs first, and who receives it?** Recommended: the Monday client brief at 08:30 Melbourne. It goes to the people who follow that client's thread, so there is no new list to keep. The alternative is a named account team per client, which needs a new field on clients.
- **P4-D5. What does one search cover?** Recommended: everything in 4.4. Billing records show to admins only, and SharePoint files only to people who connected Microsoft 365.
- **P4-D6. Should AVA drafts and briefs have a monthly spend cap?** Recommended: yes. A$150 a month across Codex drafts and routines, with a line on the Admin Features page showing use to date. When it is reached, drafts say so and briefs go out without the AVA summary.

## Phase 5: rollout polish

### Scope
- **Help.** A first-run tour of Tasks (four steps), and empty states that say what to do. An inline help topic for every Codex screen, through the existing in-app help (side panel and tips).
- **Notifications and the digest on and tuned.** The unread count shows beside Tasks in the sidebar.
- **Phone.** Tasks, the inbox, the work view and notes laid out for a phone browser. No app store app.
- **Loading and error screens** for `/tasks`, `/tasks/[id]` and projects.
- **Performance.** Codex pages measured with the Web Vitals logging (usability thread, 0130), and heavy pieces lazy-loaded (the notes panel and M365 panel already are).
- **Training.** A demo client for training, a launch note for the team, and a Codex chapter in the training deck.

**Data.** No migration, except the demo client data, which is a guarded SQL script Luke runs.

### Decisions for Luke (phase 5)
- **P5-D1. What is the launch date, and is there a pilot?** Recommended: a pilot from Monday 1 March 2027 (Luke, Chelsea, Sam K), and everyone from Monday 22 March 2027.
- **P5-D2. Is the digest on by default?** Recommended: yes, the 08:30 email digest is on for everyone, and each person can turn it off. Bell notifications are always on. The digest goes to Teams only after the Teams link from phase 2 is set up.
- **P5-D3. What is the demo client for training?** Recommended: Krusty Krab, the client already used for training screenshots. It gets seeded tasks, notes, decisions and a thread through a guarded script you run. No real client data is shown in training.
- **P5-D4. Is phone support a web layout only?** Recommended: yes, the phone browser only. No installable app or offline mode.

## What can start before the answers

These need no decision and sit inside approved scope:
- Codex search finds phase 3 notes, decisions and thread messages, behind `codex_notes`. This is the first slice of 4.4 and part of phase 3's own value. It needs no index while the data is small.
- Nothing else. The rest of 4.1 to 4.4 and all of phase 5 wait for the answers above.

## Effort

- Phase 4: about 3 weeks, 6 to 8 packs.
- Phase 5: about 2 weeks, 4 to 6 packs.
- Each phase ends with an independent review and a demo, as before.
