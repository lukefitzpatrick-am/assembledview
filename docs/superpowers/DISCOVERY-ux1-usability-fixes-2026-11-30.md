# UX1 usability fixes, batch 1

Status: batch 1, the D1 batch and HELP2 built 30 Nov 2026; batch 2 (UX2, the review's smaller findings) built 1 Dec 2026; items 5 and the Differs badge held (below).

Source: the 29 Nov usability and sync review (https://claude.ai/artifact/ESmjJaiwwkL6bi1S2LQSjX). Luke accepted all six recommended answers (D1 to D6) on 30 Nov.

## Built

| Review item | What | Switch |
|---|---|---|
| 1 (D2 A, D3 A) | Weekly Xero check email: open Differs and unmatched recent Xero invoices, to each client's finance owner and the ops list, Monday on the overdue-digest run, the first on 7 Dec 2026 (Luke, 30 Nov) | `xero_differs_digest`, on by default |
| 3 | Campaigns rows: the first cell is a real link (Ctrl or middle click opens a new tab); a plain row click follows it. Create campaign buttons are links | none (behaviour fix) |
| D1 A | Twelve guard and fix switches that were never set are on by default in code, so they go on with the release. The Admin Features page can still turn any one off. List and reasons: project files `usability-review-2026-11-29/D1-switches-never-set-2026-11-30.md`. `publish_validation` and `billed_months_choice` stay off: their descriptions carry a check to do first (S1 SELECT and plan owner fixes; the V48 finance check), which is Luke's call | the twelve, now `defaultOn: true` |
| 6 (HELP2) | Disabled buttons and menu items show why on screen (`disabledReason`), at 13 places where the reason blocks a task: finance (Edit with no MBA, In Xero Accept, row menus, forecast export and snapshot), ingest (Re-run audit, Load lines), planning audiences, AVA actions, plan draft View changes, the plan Files menu and the expert grid week menu. Two AVA buttons that share one reason show it once. Finance info tips open on click | none |
| 9 (D6 A, item 21 A) | Web Vitals kept 35 days in a new `web_vitals` table (migration 0130, authored, Luke applies) by route pattern; the daily ops-health email gets a p75 line per page with the worst five. Until 0130 runs the line says so and nothing else changes | none |
| 4 nav (D4 A) | Data quality in the Work group and Ctrl K; Unmapped CM360 in Ctrl K | the sidebar link follows `data_quality_queue` |

## Batch 2 (UX2, 1 Dec 2026)

Findings from the review's full list that needed no decision. No switch, no SQL.

| Finding | What |
|---|---|
| Unsaved edits lost outside the plan pages | Scope of work create and edit ask before leaving; the client and publisher details slide-overs ask before closing (`SlideOver` `dirty`) and warn on tab close |
| Numbers and dates in the browser's locale | Seven bare calls use `lib/format`, nine pass `en-AU`; a test blocks new ones |
| Three dots and `transition-all` | `…` in 14 busy labels; 12 `transition-all` name their properties |
| Item 3 remainder: rows with no link or key handler | Pacing expand rows (Direct, Search, Social, Programmatic) get a real expand button (`components/pacing/RowExpandButton.tsx`); Finance Periods month is a button and Download a link; Publishers name is a link; the client dashboard media table expander gets a type, label and state |

Left from the review, each needing Luke or another thread: "No data feed" label (verify on screen first), Schedule ingest in the Plan group, What's new in Help, Data quality feed (M), Admin Features speed, AVA suggested questions (AVA thread), grid semantics (parked), the stored plan file stamp (Patch Q2).

## Corrections to the review (found while building)

- Item 3: keyboard users could already open a plan from the list (the first cell was a button). What was missing was a link: no new tab, no link semantics.
- Item 5: most section pages fetch in the browser and show their own `LoadingState`; the root `error.tsx` renders inside the app shell, not over it. Section `loading.tsx`/`error.tsx` would add little. Dropped unless a server-rendered page shows a blank wait.
- Item 9 / D6 A: a daily Web Vitals summary cannot be built without storing the readings (Luke chose a table, 30 Nov; built). Vercel keeps runtime logs one day and the app cannot read them back. Needs either a small table (a migration Luke applies) or Vercel Speed Insights. Back to Luke.

## Held

- Differs count badge on In Xero and the sidebar: needs a new admin read on every page load. The email covers the job; revisit if the email is ignored.
- HELP2 left alone: the plan bar's Save draft and Publish reasons and the create page's client lock (the plan form thread owns both, H3), Campaigns row download (a split button), pagination ("first page"), "not wired yet" placeholders on the client dashboard, filter Reset, and controls where `title` is a label, not a reason.
- Items 7 (AVA streaming), 8 (client identity panel), 10 (Xero draft push discovery, after C-403): next batches.
- D1 retire step: deleting each switch's off path waits until the switches have run on in production for a while.

## Confidence

90% that the email lists the right invoices: it reads the matcher's own stored result and its expected-amount rule (`expectedAmount`). Live check on 29 Nov: 19 open Differs for November, SML001 $419.29 among them.
