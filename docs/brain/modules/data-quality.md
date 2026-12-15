# Module: Data quality queue (S17)

One queue of data problems the app's checks find. Each item names the plan (MBA), the line, the rule broken and a link to the fix, and is assigned to the plan owner. Decision S17 A (Luke, 17 Nov 2026). Stage 1 (S17 batch) built the table, the one writer, two sources, the screen and the digest section. Discovery: `notes-B60-builder.md`, refreshed in `notes-S17-builder.md`.

## Switch and data

- Switch `data_quality_queue` (Admin > Features, owner Luke), off. `requiresMarker: "0123_data_quality_items"`: off and can't be turned on until migration 0123 runs. Off: nothing is read or written, `/data-quality` redirects to Sources, which is not found, both routes answer 404, the digest has no section and its email is byte for byte as before. Stored items stay.
- Table `data_quality_items` (0123, RLS on, no policies, no ava grant; Ava's `get_my_data_quality_items` reads through `listOpenDataQualityItems`, switches `ava_helpers` and this one, never resolves or dismisses). See `DATA-MODEL.md`. One open row per rule, plan and line: partial unique index `data_quality_items_open_key` on `(rule_key, mba_number, coalesce(line_item_id, ''))` WHERE `status = 'open'`.
- Statuses: `open`, `resolved` (`resolved_by` is the actor's email, or `check`), `dismissed` (a reason, 1 to 1000 characters, enforced by a check constraint).

## The one writer (`lib/dataQuality/items.server.ts`)

- `recordFindings(ruleKeys, findings, db?)`: the only way a check writes. Null when the switch is off.
  1. Resolves the owner of every plan named (`resolvePlanOwners`, one query).
  2. Upserts each finding (`upsertDataQualityItem`): a new open item, or the open one updated (`last_seen_at`, message, fix, owner, client). `first_seen_at` never moves. A dismissed item with the same key blocks the write: dismissed stays dismissed.
  3. Resolves, per rule key the check covers, every open item it did not find (`resolveMissingItems`, `resolved_by = 'check'`).
- A dismissed key blocks for good, even after the plan is republished and breaks again (as briefed; Luke's Q4 asks whether a new published version should reopen it).
- A check must pass its complete result. A sample or a failed read must not call it: it would resolve live problems.
- A problem resolved by hand that a check still finds opens a new item (the resolved row stays as history).
- `listOpenDataQualityItems` and `closeDataQualityItem` serve the screen. Close works only on an open item.

## Plan owner (B60 Q1, built as option A)

There is no owner field. The owner is resolved when an item is written:
1. the client's finance owner (`client_finance_owners.team_member_id`, an active team member), else
2. the published version's last publisher (`media_plan_versions.published_by` matched, case-insensitively on both sides, to an active team member's primary email), else
3. unassigned (null). Luke's overdue view shows unassigned items.

A finding with no plan carries its own owner (`DataQualityFinding.ownerEmail`), used instead. Only `delivery.unmatched` sets it, to null: no plan means Unassigned, the admins' shared list (Q468).

Live (24 Nov 2026): 217 published plans; 177 have a finance owner, 55 a publisher stamp, 28 neither.

## Sources (stage 1, B60 Q2 built as option A)

Both run once a day from `/api/cron/relabel-drift` (`15 21 * * *` UTC, 07:15 Melbourne), after the drift check, through `runDataQualitySweep` (`lib/dataQuality/sources.server.ts`). The sweep is one transaction under `pg_advisory_xact_lock(hashtext('data_quality_sweep'))`: a second sweep waits for the first to commit, then reads afresh, so it never resolves an item the other has just found again. The cron's own answer (401, summary, 500 body) is unchanged whether the sweep is off, on or throws.

| Rule key | Source | Item per | Fix link |
|---|---|---|---|
| `publish.no_publisher`, `publish.burst_end_before_start`, `publish.bursts_overlap`, `publish.burst_outside_plan_dates`, `publish.plan_dates_reversed`, `publish.package_no_quantity` | `validatePlanForPublish` refusals (S1) on every published version (`media_plan_masters.published_version_id`), one query | rule, plan and line (`plan_dates_reversed` has no line); burst messages joined | `/mediaplans/mba/<mba>/edit` |
| `relabel.drift` | the drift report the cron just computed: drift findings only (an applied relabel whose map row is missing or points elsewhere). Legacy map rows are not problems | plan and target line | Relabels log, `?tab=log&mba=<mba>&id=<relabel id>` |
| `delivery.unmatched` (S5b, C-387) | the Relabels > Unmapped queue read (`getUnmappedDelivery`, 30 days of the three pacing facts, which covers the CM360 placements list and the search Orphans screen). Since UX2 (D4 A) it runs whenever `data_quality_queue` and `unmapped_delivery` (on by default; the fix links open its tab) are on, whatever `unmatched_delivery_queue` says. Read before the transaction opens, inside its own 60 s deadline (`timeoutMs` per query and a race, as the digest does). Plans of test clients are skipped, as in the publish source | plan and line where the row's suggestion names them (`relabel`, `match`, `add_line` with an id); plan and campaign (`Campaign: <name>` in the line column) when it names the plan but no line; `No plan` and campaign when it names none (a client stem from a campaign prefix is not a plan). Entities sharing a key share an item | one entity with a `relabel` suggestion: Relabels > New filled in (`?mba&line&channel&entity`, UX2); otherwise Relabels Unmapped, `?tab=unmapped&mba=<mba>`. Built by `lib/dataQuality/unmatchedFindings.ts` (pure, `unmatchedFindings.ux2.test.ts`) |
| `status.started_still_planned` (Q410/Q411, Luke 14 Dec 2026) | `media_plan_masters` (commercial status lives there): a published plan whose start date is today or earlier (Sydney) and whose end is today or later, still `planned` or `draft`. Only booked and approved campaigns are paced and counted, so it shows no pacing, spend or delivery. Test-client plans skipped. Overdue after 1 day | plan (no line) | `/mediaplans/mba/<mba>/edit` |

- A failed drift check passes null: relabel items are left as they are, publish items still run.
- A failed unmatched delivery read (Snowflake down, or past the 60 s deadline) writes nothing for `delivery.unmatched`: its open items stay open, the sweep result has no `unmatchedDelivery` key and the warning says so. No data is not fixed. A complete read resolves what is gone.
- `unmatched_delivery_queue` no longer gates the sweep (UX2, D4 A): it keeps the Relabels age column, the supplier note and the digest section only.
- Plans of test and internal clients (`clients.is_test_client`, 0112) are skipped, as the finance checks skip them. Live (24 Nov 2026): about 135 real-client items on the first run; 594 no-publisher lines on 5 test-client plans are left out.
- The publish source runs whether or not `publish_validation` is on. That switch decides whether publish refuses; the plan pages list the same problems either way, and the brief's source is the problems on published versions. The queue is the list to clear before it goes on (Luke's Q2).
- The B34 Snowflake checks (CM360 drift, label map duplicates) are not sources: they read a 10-row sample and group out the plan. Stage 2.
- Rule labels and the overdue rule live in `lib/dataQuality/rules.ts` (pure). A new check adds its keys there.

## Sources tab (Q452-469, Luke 15 Dec 2026)

`/data-quality/sources` (`components/dataQuality/SourcesClient.tsx`, Option 5 arrival grid): one row per delivery source (`SOURCES` in `lib/dataQuality/sourceArrival.ts`: Google Ads, Microsoft Ads, Meta, TikTok, Pinterest, Reddit, DV360, Taboola, CM360, Channel Factory, Vistar), 14 days across, then today's state, match rate and unmatched names. Counters filter the rows. Choosing a source opens a panel: each unmatched name beside its suggested plan line, with Relabel (opens `/data-quality/relabel` filled in). Names are grouped by client (`groupNames`, `lib/dataQuality/nameGroups.ts`: client of the suggested plan or stem via `clientNamesFor`, else the stem, else the search account, else "No client found" last), each a native `<details>` with count, impressions and spend, collapsed when there is more than one group. The grid header carries the month over the day numbers; yesterday's date is dark. A "Past relabels and undo" link opens the relabel log. Any admin (Q465), switch `data_quality_queue`.

- Read: `GET /api/data-quality/sources` (`requireRole(["admin"])`, then the switch) runs `readSourceArrival` (`sourceArrival.server.ts`, two SELECTs) and `getUnmappedDelivery` side by side, then `clientNamesFor` (`clientNames.server.ts`, one SELECT; a failure only drops the group names) for the client groups. A failed unmatched read still returns the grid (`unmatchedError`).
- Source of a row: `sourceKeyOf` / `SOURCE_KEY_SQL` (keep the two in step). Programmatic rows split by platform key shape: md5 = DV360 (FX1), digits = Taboola, anything else on video = Channel Factory. CM360 hand rows count under CM360 (C-687).
- Channel Factory and Vistar counts come from `RAW.PARTNER_DELIVERY_DAILY` (a 10:15 load reaches the fact at the 10:25 refresh, PH3-2; uncoded Channel Factory rows included, C-685). Vistar rows resolve as `VW_PACING_PARTNER_OOH` does. A file's sync time is the first loaded file received today, else the newest loaded file; failed files never count.
- Two questions judged apart (Luke: Reddit can be quiet for 13 days). Sync: the newest of the fact row stamps, the platform schema's `INFORMATION_SCHEMA.TABLES.LAST_ALTERED` (moves on quiet days; checked 15 Dec) and, for email sources, `RAW.PARTNER_FILE_INGEST_LOG.RECEIVED_AT`. Rows expected: plan lines live yesterday (burst covers it) that the source delivered on in the last 30 days (plan `PLATFORM` is free text, so it is not used).
- `arrivalState` (pure, tested): not synced today and past the deadline (expected time plus 1 hour, Q457) is `missing` only with live lines, else `quiet` ("Synced, nothing running"). Synced: no rows is `no_rows` with live lines, else `quiet`; under half the 7-day average is `partial`; the first sync today after the deadline is `late` (the daily record's `first_synced_at`; an email file's first file today). Vistar files are not expected at weekends; Channel Factory files land about 10:05 every day, weekends too. A file source with no record yet is judged on its first file today. `judgeSource` wraps it with yesterday's rows and the 7-day average; the page, the daily record and ops health all call it.
- Stamps leave Snowflake as Melbourne text. `PACING_FACT.MAX_FIVETRAN_SYNCED_AT` holds a UTC wall clock in a TIMESTAMP_TZ; SOCIAL and SEARCH hold UTC in NTZ; `RECEIVED_AT` is UTC.
- Past days show rows only (in, fewer than usual, none).
- Daily arrival record (Q458): `data_source_arrivals` (0165), one row per Melbourne day and source. `/api/cron/data-source-arrivals` (every 30 minutes, 18:00 to 04:30 UTC so AEDT and AEST both cover it; acts 05:00 to 14:59 Melbourne, switch `data_quality_queue`) runs `recordArrivals` (`arrivalRecord.server.ts`): one Snowflake read, `judgeSource`, upsert. `first_synced_at` is kept once set (COALESCE), so a second Fivetran sync later in the day does not make a source late. Before 0165 the cron answers `no table` and reads nothing.
- 10:00 email (Q466): the first run from 10:00 claims `report_digest_sends` kind `data_source_late` for the day, even when all is fine, then emails `getOpsEmailRecipients` only when a Fivetran source is `missing` or `late`. Email files are due at 10:00 and late only from 11:00, so they get their own decision at 11:00 (kind `data_source_late_files`). At most one email a day for each. A failed send deletes the claim so the next run tries again.
- Home notice (Q452, missing only): `GET /api/data-quality/missing` (admin, switch off = empty list, Postgres only) reads today's `missing` rows; `AdminHome` shows "Missing data today: ..." with a link to Sources.
- Ops health (Q463): the "Data sources" check replaces "Warehouse freshness" and "Row-volume anomaly". Same sources and rules (`sourcesHealth` in `lib/ops/health/status.ts`): missing or no rows red, late or partial amber.
- Not ours, ignore (Q464): `data_source_ignored_names` (0166). `POST /api/data-quality/ignored` (reason required) hides a name (channel and platform entity id); `DELETE ?id=` restores it (the row stays, `restored_at` set). Both admin, switch, `withAdminAudit`. The Sources route drops live ignores from `unmatched` and returns every ignore as `ignored` (the page's Ignored names list, restored ones as history). The sweep drops them before `unmatchedDeliveryFindings`, so their open items resolve. `liveIgnoredKeys` checks the table with `to_regclass` first because it runs inside the sweep's transaction.

## Screen and routes

- Tabs (`DataQualityTabs`): Sources (`/data-quality/sources`) and Queue (`/data-quality/queue`). `/data-quality` redirects to Sources (Luke 15 Dec). The relabel page (`/data-quality/relabel`, moved from Work, Q454; `/pacing/admin/relabels` redirects with its query) has no tab or Ctrl K entry: it opens from a name's Relabel button, the Sources log link and old links.
- `/data-quality/queue` (`app/data-quality/queue/page.tsx`, `components/dataQuality/DataQualityClient.tsx`). Admin only (the one staff role, and the one unscoped role); a client, or an admin viewing as a client, is sent to `/unauthorized`. The sidebar's Work entry is `/data-quality` (opens Sources); the queue is in Ctrl K; the sidebar hides it while `data_quality_queue` is off (the switch is browser-visible for that).
- Filters: owner (all, Mine, unassigned, each person), rule, client, Overdue only. The ops list (`getOpsEmailRecipients`, Luke by default) opens on every owner's overdue items; everyone else opens on their own (Mine). Overdue items come first, oldest first within each group.
- Each row: plan and client, line, rule and message, owner, days open with Overdue, the fix link, Resolve (asks first in the shared `Dialog`), Dismiss (the shared `Dialog`, reason on the field through `useFieldErrors`). Results go through `announce()`.
- `GET /api/data-quality` (open items), `PATCH /api/data-quality/[id]` (`{ action: "resolve" }` or `{ action: "dismiss", reason }`). Both `requireRole(["admin"])`, then the switch.
- Overdue: open more than 3 whole days (`OVERDUE_AFTER_DAYS`; a rule may set its own `overdueDays`).
- shortcut: the list is not paged (about 135 open items live, test clients skipped). Page in SQL past a few thousand.

## Digest

The pacing digest (`30 22 * * 1,4` UTC, Tue and Fri 09:30 AEDT; schedule unchanged; it goes to the ops list, Luke) gets a Data quality section with the switch on. It shows overdue counts only: the overdue total, then each owner with overdue items (unassigned is one) and their overdue count, most overdue first, and a link to `/data-quality/queue` on `APP_BASE_URL` (none when unset). Owners get no email of their own; whether they should is Luke's Q1. With the switch off the email is byte for byte as before and the `data_checks` stage log line has no `dataQuality` key. `loadDigestDataQuality` sits beside the B34 and S5 loaders under the same 45 s deadline; a failed read says "not available" and the digest still sends.

## Tests

`lib/dataQuality/__tests__` (`dataQuality.db` on a local Postgres, including the S5b unmatched delivery cases via `DATA_QUALITY_TEST_DATABASE_URL`, a `*_dq_test` database; `rules.s17`; `switchOff.s17`), `lib/ops/digest/__tests__/dataQuality.s17` and `dataChecks.b34`, `app/api/cron/relabel-drift/__tests__/route.s17`, `app/api/data-quality/__tests__/routes.s17`, `app/data-quality/queue/__tests__/page.s17`, `lib/dataQuality/__tests__/nameGroups`, `components/dataQuality/__tests__/DataQualityClient.s17` (Vitest).
