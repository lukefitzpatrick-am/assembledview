# C-318: plan masters with no version

Status: done 1 Dec 2026. Luke ran 0134 and the cleanup in Supabase: 19 rows archived in `deleted_records_archive` (batch `c318_versionless_masters`: 14 masters, 3 My Hours links, 1 draft, 1 presence), 14 masters deleted, golf022 kept (Q1).

## What was found (read-only, live Supabase, 30 Nov 2026)

15 rows in `media_plan_masters` have no `media_plan_versions` row (14 were counted on 18 Nov; bicau010 is new since then). Every table with an `mba_number` or master id column was checked for rows pointing at them.

| Master | MBA | Client / campaign | Created | Points at it | What it is | Recommended |
|---|---|---|---|---|---|---|
| 291-297 | x9seq... (7) | X9 Seq Test Client | 2-3 Aug 2026 | nothing | X9 sequence test rows, no client id | Delete |
| 298-301 | x91a/x91b... (4) | X9.1 Seq Client | 3 Aug 2026 | nothing | X9.1 test rows, no client id | Delete |
| 10014158 | penfold024 | Penfolds, 707 Masterbrand | 8 Oct 2026 | 1 My Hours link | Re-made 4 days later as penfold026 (5 versions) | Delete, with its My Hours link |
| 10015358 | golf030 | Golf Australia, MyGolf AO Promo | 12 Oct 2026 | 1 My Hours link | Re-made 11 minutes later as golf031 (2 versions) | Delete, with its My Hours link |
| 10015866 | bicau010 | BIC, Vibbies | 25 Nov 2026 | 1 My Hours link, a working draft (2 lines) and presence | Re-made 7 minutes later as bicau011 (2 versions) | Delete, with its link; the draft and presence go with it |
| 191 | golf022 | Golf Australia, TeeMates FY26 July | 2 Apr 2026 | nothing | Completed Jul 2025 plan ($3,896) with no twin. It was created the same morning as golf021, so it probably came from the April import, and its version never arrived. | Keep until Q1 is answered |

No version, billing, finance, Xero, KPI, creative, task or time entry row points at any of them.

The three real duplicates also have a My Hours task each (penfold024, golf030, bicau010). The SQL removes the app's link rows only; the tasks in My Hours itself should be archived there by whoever owns My Hours. No time has been logged against them in the app.

## The fix that stops new ones

- S3 A3a: a line refusal on create's first publish no longer writes a master.
- C-318 follow-up: the server's body refusals (buy type, burst dates, publisher guard, fixed cost date) are now asked with `validateOnly` before the master is written.
- What is left: a failure inside the save transaction itself (a database error) can still leave a master. That is rare, and the page keeps the master so the next Save reuses it.

## SQL

`db/migrations/manual/2026-11-30_C318_versionless_masters_SUPABASE.sql` (run 1 Dec 2026, marker `c318_versionless_masters`).

- Step 0 lists the rows.
- Step 1 copies every row it will delete (the 14 masters, 3 My Hours links, and the draft and presence rows that cascade) into `deleted_records_archive` (migration 0134, run first), then deletes the 14, in one guarded transaction. It stops unless the archived count equals the deleted count. It stops if any target has gained a version or a new reference. It runs only once, because a `migration_markers` key records the run.
- Step 2 checks the result.

## Questions for Luke

1. golf022 "TeeMates FY26 July" (Golf Australia, Jul 2025, $3,896, completed) has a record but no plan, and nothing else refers to it. **Recommended: keep it for now.** If you know the campaign was real and you want it in the app, someone re-enters it as a new plan. If it was never real, say so and it joins the delete.
2. Go to run steps 0 to 2 of the SQL file in Supabase? **Recommended: yes,** after you answer Q1.

Confidence: 95% that the 14 are safe to delete. They have no versions and no references, 11 are test rows, and 3 have a live twin.
