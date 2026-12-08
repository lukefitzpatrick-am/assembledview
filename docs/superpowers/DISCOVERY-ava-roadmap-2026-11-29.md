# AVA roadmap: prominent, evidence-backed, acting on natural language

Status: Approved. R1 on 29 Nov; R2 to R10, the fixed-helper read rule and the two C-200 and Graph exceptions as recommended on 30 Nov. Phase 1 built behind switches that stay off (1.1 to 1.10; 1.4 tool steps and Stop first). Phases 2 to 4 in progress. The action log is migration 0131 (0130 was used and withdrawn).
Date: 29 Nov 2026
Builds on: `AVA Documents and Decisions` research page (29 Nov) and the usability and sync review (29 Nov, items 7 and AVA rows).
Repo read at `060811a` (head of the pending release branch).

## Where AVA is today (verified in code)

- One floating chat widget (`components/ChatWidget.tsx`, about 1k lines), mounted by `components/ClientLayout.tsx` for admins only and imported statically, so it is in every page's client bundle.
- One endpoint, `/api/chat-v2`, which waits for the whole reply (no streaming, no Stop, no tool status).
- 39 tools, each tagged `read` or `write` in `lib/ava/tools/toolAccess.ts`. Writes that exist today: form patch and line-item loads into the plan form (a person saves), ingest accept, billing revision preview and apply (finance pages, preview token), client brain save, workbook and report generation.
- Taint (F14, C-372): reading free text written by staff or clients drops write tools and web search for the rest of the chat. Client-held until C-195.
- Codex has `ava_task_proposals` (filled by Fireflies today). Agreed with the Codex thread on 29 Nov: AVA does not write there or make its own tables; it creates tasks through Codex's `createTask` with source `ava` after a person confirms, and links them through Codex's `codex_links` (migration 0127).
- Graph: `createPartnerGraphToken` (app-only, client credentials) is used by partner ingest and `search_client_files`. There is no delegated (per-user) Microsoft token anywhere.

## The one rule for every write

AVA interprets, the app proposes, a person confirms in the app's own screen, the app's existing function writes under that person's role, and the ask, the proposal and the confirmer are recorded.

1. Ask: the person types a request.
2. Proposal: AVA calls a `preview_*` tool. The app (never the model) computes a structured diff: lines, bursts, amounts in cents, months, and the checks that ran. The proposal carries a signed preview token bound to the person, the record and its version.
3. Confirm: the page shows the diff in its own UI (dialog or form state). Chat text can never confirm.
4. Write: the existing save or finance route runs with the person's session and role checks. AVA gets no route of its own that writes.
5. Record: the existing audit (plan versions, `billing_revisions`, `finance_edits`) plus one link row: ask, proposal hash, confirmer, result id.

Stops: a tainted chat gets no `preview_*` tools; a client role gets no AVA and no write tools at all; a stale token (record changed) refuses.

Tiers:

| Tier | What | Guard |
|---|---|---|
| A, drafts | A draft media plan from a brief; a drafted reply or document; a Codex task proposal | Saved only as a draft version or a proposal. AVA never publishes |
| B, reversible edits to drafts | Line, burst and date changes on an unpublished plan | Lands in the plan form; the person saves; the version is kept |
| C, finance | Billing timing revision, prebill, underspend record | Preview and confirm only; never on invoiced months; above-plan rules apply; a second finance admin confirms any proposal over the threshold (R5) |

AVA never: publishes a plan; sends to accounts; approves or un-approves a billing record; stores an above-plan release reason; adopts a Xero figure; writes to Xero; undoes a true-up; edits an invoiced month; writes anything for a client user.

## Phases

### Phase 1: read only, ship fast

| # | Capability | Effort | Risk | Depends on | Gate |
|---|---|---|---|---|---|
| 1.1 | Scanned PDF says so (`search_client_files`) | XS | none | none | none (built) |
| 1.2 | Lazy-load the AVA widget (`next/dynamic`, no SSR) | XS | low, UI smoke | none | none |
| 1.3 | Evidence block: figure, source function, as-at date, link, on every decision answer | S–M | low | measure registry | R1 |
| 1.4 | Streaming, Stop, one status line per tool (installed SDK, no new package) | M | medium, chat core | none | R1, R10 |
| 1.5 | Docked panel and Ctrl K "Ask AVA", page-aware suggested prompts from the Help topic for the route | M | low | 1.2 | R1, R2 |
| 1.6 | Why is this invoice held? | S | low | S14 switch on | R1 |
| 1.7 | Pacing: what needs attention today (ladder, then scenario options) | M | low | none | R1 |
| 1.8 | My data quality items (purpose tool, not a grant) | S | low | 0123 applied | R1 |
| 1.9 | Month-end ready to send | M | low | 1.6 | R1 |
| 1.10 | Home "My priorities" (read only: my items, my tasks due, my holds, my pacing alerts) | M | low | 1.6–1.8 | R1, R9 |

### Phase 2: reporting, insight and proposals

| # | Capability | Effort | Risk | Depends on | Gate |
|---|---|---|---|---|---|
| 2.1 | Reporting Q&A: app functions first, `query_data` on `AVA_READONLY` second, evidence block always; commentary in the insight-commentary style | M | medium, wrong-number risk | 1.3 | `ava_data_query` on |
| 2.2 | Plan change impact before Publish (publish checks, invoiced-month check) in `_form` | M | medium, twin pages | plan form merge | R1 |
| 2.3 | AVA proposes tasks; on the person's confirm it calls Codex `createTask` (source `ava`) and links them in `codex_links` | S | low | Codex 0127 | R4 |
| 2.4 | Daily priorities brief per person from app data only | M | low | 1.10 | R9 |

### Phase 3: acting on natural language (the write rule)

| # | Capability | Effort | Risk | Depends on | Gate |
|---|---|---|---|---|---|
| 3.1 | Action link table `ava_action_log`, migration 0131 (authored, Luke applies) | S | low | none | R4 |
| 3.2 | Tier A: draft plan from a brief, saved as a draft version | L | medium | `plan_drafts` on, 3.1 | R7 |
| 3.3 | Tier B: natural-language edits to a draft plan, through the form | M | medium | existing form patch, 3.1 | R1 |
| 3.4 | Tier C: billing timing, prebill and underspend proposals with the second-look threshold | M | high, money | existing revision tools, 3.1 | R5, R6 |

### Phase 4: Microsoft 365 and to-do loads

| # | Capability | Effort | Risk | Depends on | Gate |
|---|---|---|---|---|---|
| 4.1 | Server-side taint record (closes C-195) | M | low | none | precondition for 4.2+ |
| 4.2 | Per-user delegated Graph tokens from Codex's token service (`codex_m365_connections`, 0128); AVA asks only for Mail.ReadWrite to write drafts | M | high, private mail | Codex 0128, Entra consent | R8 |
| 4.3 | Email and Teams to Codex task proposals (capture-tagged, untrusted) | M | medium | 4.1, 4.2, 2.3 | R8 |
| 4.4 | Drafted replies to the person's Outlook Drafts (never sends) | M | medium | 4.2 | R8 |
| 4.5 | Fireflies action items to tasks per person, confirmed, through `createTask` | S | low | 2.3 | none |

## Shared with the Codex thread (agreed 29 Nov)

- Tasks: AVA creates Codex tasks only through Codex's `createTask` with source `ava`, after a person confirms, and links them through `codex_links` (0127: `from_kind`, `from_id`, `to_kind` in client, mba, line, billing, note, task, m365_mail, m365_message, m365_file, `to_ref`, `label`, `created_by` from the session). The chat turn and the confirmer go in `ava_action_log`. No AVA task or link tables.
- Microsoft 365: one server-only Graph token service owned by Codex (`codex_m365_connections`, 0128), per-user delegated tokens from the server session, never for another person. Codex owns the read scopes. AVA's only extra ask is Mail.ReadWrite for drafts; the person sends from Outlook, so no Mail.Send.
- Numbers: AVA's KNOWN-ISSUES block is C-502 to C-509 (renumbered: C-480 to C-499 clashed with the naming pack); AVA migrations are 0130 to 0132.

## Gates for Luke

| Gate | Question | Recommended |
|---|---|---|
| R1 | Approve the phase 1 build behind switches that stay off | Yes |
| R2 | Where AVA lives | A docked right panel opened from the header and Ctrl K, remembering open or closed per person; the floating bubble goes |
| R3 | Who gets AVA | Staff only. Clients get no AVA and no write tools (standing) |
| R4 | Audit link for AVA actions | New table `ava_action_log`; plan versions, billing revisions and finance edits stay the main audit |
| R5 | Second-look threshold for finance proposals | A$10,000 per proposal, confirmed by a different finance admin |
| R6 | Finance actions AVA never does | The "AVA never" list above |
| R7 | Draft plan from a brief | Yes, as a draft version only, with `plan_drafts` on |
| R8 | Microsoft 365 for AVA | Use Codex's per-user connection; AVA adds only Mail.ReadWrite for drafts. Never Mail.Send. After 4.1 |
| R9 | Daily brief delivery | In-app home view first; email later |
| R10 | Chat modernising | Stream with the installed Anthropic SDK; no Vercel AI SDK package |

## Confidence

80% overall. Effort figures come from reading the code, not from a build. Not checked: Entra tenant consent policy for delegated Mail and Chat scopes, and Assembled's Microsoft licences.
