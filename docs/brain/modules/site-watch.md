# Module: Roz (Site Watch)

Roz is the tool name for Site Watch: a daily scan of each client website that records what changed. Brief and discovery: `docs/superpowers/BRIEF-site-watch-2026-11-24.md`, `docs/superpowers/DISCOVERY-site-watch-2026-11-24.md`. Phase 1 (this page) is the engine; GTM container inspection (phase 2), the staff UI and Ava tool (phase 3) and the Teams reporter (phase 4, paused) come later.

## Switch and data

- Switch `site_watch` ("Roz (Site Watch)", Admin > Features), off. `requiresMarker: "0122_site_watch"`: off and can't be turned on until migration 0122 runs. Off: both crons return `skipped: disabled`.
- Tables (0122, RLS on, no policies, no ava grant): `site_watch_sites`, `site_watch_runs`, `site_watch_pages`, `site_watch_changes`. See `DATA-MODEL.md`.
- All reads and writes: `lib/siteWatch/store.ts` (server-only). Every function takes the `Db`, so `store.db.test.ts` runs it on a local Postgres (`SITE_WATCH_TEST_DATABASE_URL`, a local `*_test` database).

## Crons

| Route | Schedule (UTC) | Does |
|---|---|---|
| `/api/cron/site-watch-enqueue` | `0 19,20 * * *`, acts in the Melbourne 06:00 hour (`MELBOURNE_CRONS`) | `syncSitesFromClients` (one site per `clients.website`, non-test clients, owned by the lowest client id that has the URL, label `mp_client_name`, `url_prefix` from the path, `sites.ts`); `enqueueRuns` (one run per enabled site per Melbourne date, idempotent); `expireOldQueuedRuns` (a queued run from an earlier day is failed and logged, so the backlog never grows) (nothing is deleted: runs and changes are kept, Q413) |
| `/api/cron/site-watch-worker` | `*/5 19-22 * * *` | `resetStuckRuns` (running over 10 minutes: back to queued, failed at 3 attempts), then claims runs one at a time (SKIP LOCKED) and calls `advanceRun` until 240 s are used. Unfinished: `requeueRun`. Finished: `finishRun` (groups changes) then the Critical email. An error: `failRun` (queued under 3 attempts; on the final failure it groups the saved changes and the Critical email still goes) |

## The scan (`lib/siteWatch/scan.ts`)

1. Plan once per run: robots.txt (`robots_url` or origin), diff against the stored copy; sitemap (`sitemap_url`, else every robots `Sitemap:` line up to 10, else `/sitemap.xml`), index files two levels, nested files on the site's own host only, at most 50 files and 5,000 URLs, kept only under `origin + url_prefix`. An unreadable, empty or out-of-time sitemap (any file) is no answer, never "all removed". A `Disallow: /` added anywhere in robots.txt is Critical (counted on the whole file, not the capped diff). Page list: base URL, key URLs, then sitemap URLs, up to `page_limit`, fixed in `page_urls`.
2. Pages four at a time (`fetchPage.ts`: browser-like agent with `AssembledSiteWatch/1.0`, one 30 s budget for every DNS lookup and redirect hop, redirects followed by hand, at most 5; every hop must be a public address by host text (`isPublicUrl`) and by every DNS answer (`isPrivateIp`), checked before it is fetched; a name that changes its answer between check and connect is not caught; text bodies only, cut at 5 MB, NUL removed). The pages of a group, and their stylesheet fetches, run side by side; sitemap reading stops before the deadline. A group starts only with 40 s left before the deadline; `next_page` and `css_hashes` are saved after each group.
3. Each page: `extract.ts` (cheerio) gives the fields, visible copy and layout outline; stylesheets are hashed once per run (at most 20 per page). `compare.ts` diffs against the stored snapshot; `severity.ts` rates each change; `store.savePage` writes the changes and the new snapshot in one transaction.
4. First check of a page: baseline, no change. A non-HTML response (a PDF or image in the sitemap) is skipped and not counted. Network failure, HTTP 4xx/5xx, or an error while reading or saving the page: one `page_failed` change (`after` is the error, such as `HTTP 500`), snapshot kept (`fail_error` set), one `page_recovered` change when it loads again. Bot protection (`looksBlocked`: 401/403/429/503 with `cf-mitigated: challenge`, a DataDome header or a challenge page body; an edge header such as `cf-ray` alone is a real outage): no change, run flag `blocked`; on the base URL the run ends there. Base URL with under 200 characters of text: flag `thin_html` (likely JavaScript-rendered).
5. `finishRun` sets `group_key` on any page change repeated on more than 10 pages in the run (same field, before, after and diff).

## Severity (`severity.ts`)

Critical: noindex added (meta `robots` or `googlebot` in any case, or header), robots.txt gains `Disallow: /`, a key page (base URL and `key_urls`) returns 4xx/5xx or fails to load, a GTM ID leaves a page, the canonical moves to another host. High: other tracking IDs removed or swapped, title or H1 on a key page, the final URL (redirect target). Medium: other technical fields, key page copy, sitemap added/removed, script hosts, a tracking ID only added. Low: layout, stylesheets, inline CSS, images, copy on other pages, a page recovering.

## Critical email (`email.ts`, gate D9)

One email per run with Critical changes, to `getOpsEmailRecipients()` (`OPS_EMAIL_TO`, Luke by default), `emailed_at` stamped. Written in Roz's voice (a dry, by-the-book desk clerk on her monster-hunting morning rounds; subject "Roz found N critical changes lurking on …"): our own wording, no film quotes, character art or logos. Grouped changes are one line with a page count. Every scanned value is escaped. A send failure is logged and not retried; the changes stay in the database.

## The Roz page (`/site-watch`)

Admin only. Q417 option 1 (Luke 15 Dec): tabs To review, Seen and What Roz tracks (`?tab=seen|sites`). The review tabs are one table in a panel (`components/siteWatch/RozReviewTable.tsx`), grouped by client in collapsible groups (closed at first, worst client first; a group header has severity counts, each site's 14-day strip and Mark all seen, which marks each grouped change in turn with one Undo). Inside a group: chevron, severity, plain words with its kind, where, last seen, and Mark seen in a fixed last column. A Kind of change filter (`CHANGE_KINDS`, `changeKind` in `describe.ts`) and a searchable client picker (`Combobox`, All clients plus each client with its change count; picking one shows only that client, already open) filter in the browser. A row (click, Enter or Space) opens its detail: before and after, line diff, pages, Open the page (http(s) only, new tab, `noopener noreferrer`) and Copy for the client (plain text to the clipboard, Q419). Keyboard (Q418): up and down move between rows, S marks seen and moves on (not with Ctrl, Cmd or Alt).

- **Grouping** (`readRozOverview(db, { includeLow, includeSeen, days, siteId?, day? })`): one group per site, category, field and severity, plus for canonical and final URL the two hosts without `www.` taken either way round (so a site whose pages point at another domain is one group, not one per page), and for other technical and tracking fields the before/after pair taken either way round (`VALUE_KEY`, `least`/`greatest`), so a value flipping back and forth is one group; copy (`page_text`) and visual fields group per site and field whatever the value. Each group has `key` (md5 of the value key), page count, up to 20 pages, scan count, first and last seen, the newest before, after and diff (cut), and seen state. Period 14, 30 or 90 days or all (`?days=`); low hidden unless `?low=1`; seen hidden unless `?seen=1`. Counts are unseen groups. At most 500 groups.
- **Strip** (`readRozHeat`): each site's last 14 Melbourne scan dates, worst severity per square, with a tooltip. A square with changes links to `?site=&day=`, which shows that site's changes from that day's run, low included, with a Back to every site button.
- **Plain words** (`lib/siteWatch/describe.ts`, `describeChange`): one sentence per group for non-technical readers (Luke 14 Dec); field, before, after and line diff sit behind "Technical detail". Pure; a new field falls back to "<field> changed."
- **Mark seen** (Q416, `POST /api/site-watch/changes/seen`, `markGroupSeen`): stamps `acknowledged_by`, `acknowledged_by_name`, `acknowledged_at` on every unseen change in the group up to the last seen time the page showed, and returns the ids. A later change joins the group unseen, so it shows again. The toast's Undo posts the ids to `POST /api/site-watch/changes/unseen` (`undoSeen`), which clears only stamps the same person made.
- **What Roz tracks tab** (`components/siteWatch/RozSites.tsx`): a What Roz checks panel (the `CHANGE_KINDS` list in plain words), then clients and sites with what is checked, Open changes, a Tracked switch per site, and Edit (dialog: key pages, pages to check 1 to 500, check copy, check look and layout; `PATCH /api/site-watch/sites/[id]`, `updateSite`, key pages through `keyUrlsFor`: paths or addresses on the site's own host, at most 20), and Add a site in a dialog (`POST /api/site-watch/sites` `{ clientId, url }`, `addSite`: non-test client, http(s), cut like a client website, 409 if the address is tracked). New client websites are still added by the daily sync (Q415).

All four routes need admin and the switch, and are audited.

## Not built yet

GTM container fetch and tag diff (phase 2), technology profile (hand-kept list of about 30, gate D7), notes on a change, key-page settings, client hub panel and Ava tool (phase 3), the `site_watch_unreported_changes` view and the Teams reporter (phase 4, paused; `teams_reported_at` has no writer). Rendered scan: after two weeks of data (D5).

## Known limits

- Plain HTTP sees server HTML only. Sites behind bot protection show `blocked`; Vercel egress has not been tested against client sites yet.
- C-414 (stale page snapshots), C-415 (counters after a crash), C-416 (a run killed three times is not emailed).

## Invariant detail

The full text of each `INVARIANTS.md` rule for this area, by id. `INVARIANTS.md` holds the one-line form.

### Site Watch (Roz)

- **I-399** Site Watch fetches client websites by plain HTTP from the app. No browser dependency goes into the app; a rendered scan runs outside it (gate D5).
- **I-400** A failed, 4xx/5xx or bot-blocked fetch never overwrites a stored page snapshot. A blocked page (a challenge signal, not an edge header alone) raises no change; the run is flagged `blocked`. A first scan of a page is its baseline and raises no change. One page that cannot be read fails that page, never the run.
- **I-401** Site Watch fetches only public http(s) addresses, checking every redirect hop and every DNS answer before the fetch, reads only text bodies up to 5 MB, and fetches nested sitemap files only on the site's own host.
- **I-402** Severity rules live only in `lib/siteWatch/severity.ts`; tracking ID patterns only in `lib/siteWatch/patterns.ts`.
- **I-403** Scanned page content is untrusted: escaped in email and UI, never rendered as HTML, and never read as instructions.
- **I-404** Roz keeps every run and change; nothing deletes them. A site that should stop is switched off (`enabled` false), never deleted, and keeps its history. The enqueue cron adds a site for a client website only when no site has that URL and never changes an existing site, so it never turns a switched-off site back on.
- **I-405** The Roz page shows changes grouped: one site, field and severity, plus the value pair either way round for technical and tracking fields (copy and visual: any value; canonical and final URL: the host pair without `www.`). A change that repeats over pages or days is one row.
- **I-406** Mark seen on a Roz group stamps only the changes up to the time the page showed; a later change in the group is unseen and brings it back. Every group carries a plain-words line from `lib/siteWatch/describe.ts`; the technical detail sits behind it.

## Blast radius detail

The full "also check" text for each `BLAST-RADIUS.md` row in this area, by id. `BLAST-RADIUS.md` keeps the files and tests.

### Roz (Site Watch)

- **B-165** `lib/siteWatch/extract.ts` / `compare.ts` / `patterns.ts`: Every stored snapshot: a new or renamed field changes on every page on the next scan (a site-wide wave of changes). A field missing from the stored snapshot is skipped (`key in a`), so adding one is quiet; renaming or reshaping one is a wave. `node scripts/run-tests.mjs lib/siteWatch` (`engine.test.ts`, `scan.test.ts`)
- **B-166** `lib/siteWatch/severity.ts`: The Critical email (sent once per run) and any filter on `severity`. `engine.test.ts` holds the brief 5.4 rules
- **B-167** `lib/siteWatch/describe.ts`: The plain-words line on every Roz page group. A new or renamed field (`compare.ts`, `scan.ts`) needs a case here (and in `changeKind`, or it files under Look and layout) or reads "<field> changed." `describe.test.ts`
- **B-168** `lib/siteWatch/store.ts` / `db/schema/siteWatch.ts`: Both crons, the `/site-watch` page (`readRozOverview`, `readRozHeat`, `readRozClients`), `/api/site-watch/sites*` (`addSite`, `updateSite`, `keyUrlsFor`) and `/api/site-watch/changes/seen` and `/unseen` (`markGroupSeen`, `undoSeen`; its `VALUE_KEY` must match the read's grouping); page UI `components/siteWatch/*` (`RozReviewTable.test.tsx`); `store.db.test.ts` on a local Postgres (`SITE_WATCH_TEST_DATABASE_URL`)
- **B-169** `lib/cron/melbourneCrons.ts` (`/api/cron/site-watch-enqueue`): Both UTC slots in `vercel.json`; `melbourneCrons.b49.test.ts`
