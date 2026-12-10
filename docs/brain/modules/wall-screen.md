# Module: Wall screen

The office TV that loops an agency overview. Discovery and decisions D1 to D6: `docs/superpowers/specs/2026-12-10-wall-screen-discovery.md`. Phase 1 is the screen, the snapshot, the device links and the Postgres slides. Phase 2 adds each news publisher's lead story, optimisations (D4) and a new business holding slide. Results and creative come later. Board access is parked (D3).

## Rules

- **No dollar amounts, ever (D1).** Client names and results show; budgets, spend, revenue and media under management never do. `ScreenSnapshot` (`lib/screen/types.ts`) has no money field. `buildScreenSnapshot` blanks any client or campaign name that carries a dollar figure, and `assertNoMoney` refuses a snapshot with a money key or value, both when it is built and when it is served.
- **Lead stories (D5, changed by Luke 10 Dec).** For each publisher in the fixed feed list `SCREEN_NEWS_FEEDS` (`lib/config/endpoints.ts`), its newest feed item from the last 72 hours: headline, the publisher's own standfirst from the feed `description` (about two sentences, WordPress tails removed), source and link. Never the article body. A headline with a dollar figure is skipped for the next story; a summary sentence with one is dropped; a link off the source's own site or not https is blanked.
- **Optimisations (D4).** `screen_optimisation_days` (0136): one row per day, platform (`google_ads`, `meta`) and ad account with the count of changes made by people. No person's name. Filled today by admin import of connector pulls (C-440).
- **Published cut only.** `lib/screen/sources.server.ts` joins on `PUBLISHED_VERSION_JOIN_SQL` (pointer AND stamp), leaves out test clients (`is_test_client`) and cancelled plans, and selects no money column.
- **The device link is the authorisation (D6).** Token `<id>.<base64url HMAC-SHA256(key, "screen-link.<id>")>`, key from `SigningPurpose` `wall-screen` (`APP_SIGNING_SECRET`). Nothing secret is stored. `resolveScreenLink` checks the MAC, then that the `screen_links` row is not revoked or expired. Rotating `APP_SIGNING_SECRET` ends every link.

## Switch and data

- Switch `wall_screen` ("Wall screen", Admin > Features), off, `requiresMarker: "0135_wall_screen"`. Off: the cron skips, the page and feed are 404, the admin API is 409.
- Tables (0135, RLS on, no policies, no ava grant): `screen_snapshots`, `screen_links`. All reads and writes: `lib/screen/store.server.ts`.

## Flow

| Piece | Path | Does |
|---|---|---|
| Cron | `/api/cron/screen-snapshot`, `*/15 * * * *` | Acts 06:00 to 19:59 Melbourne (`?force=1` any hour, still needs the cron secret). `buildAndStoreSnapshot`: campaigns live today and starting tomorrow to today + 30, clients, distinct publisher text on live lines, and the newest all-clients live-only `pacing_portfolio_snapshots` counts (no older than 3 days; null before 0081). News (`lib/screen/news.ts`, `newsFetch.server.ts`): the four feeds are read when the stored copy is 55 minutes old (8 s each, a failed feed is skipped), one lead story per publisher in feed-list order; when every feed fails the stored copy rides along for up to a day. Optimisations (`readOptimisationDays`, `summariseOptimisations`): the 7 days to the newest imported day against the 7 before, by platform, top five accounts (one client on both platforms shows once); null before 0136 or with nothing imported in 14 days. Deletes snapshots older than two days, keeping the newest. |
| Page | `/screen/[link]` | Server: switch, link, newest snapshot. Client `WallScreen`: 1920x1080 stage scaled to fit, 12 s per slide, polls the feed every 5 minutes, keeps the last good snapshot offline, a 404 shows "no longer active", reloads in the Melbourne 4am hour only after the feed answers 200 (offline it keeps playing), hides the cursor. |
| Feed | `GET /api/screen/[link]/feed` | `{ snapshot }`, `Cache-Control: no-store`. 404 for a bad, revoked or expired link (the TV shows "no longer active"); 503 with the switch off (the TV keeps its last loop). |
| Admin | `/admin/screen-links`, `GET\|POST /api/admin/screen-links`, `POST /api/admin/screen-links/[id]/revoke`, `POST /api/admin/screen-optimisations/import` | `requireAdmin`. Make (name, optional expiry), copy, revoke. Import an optimisations file (`assembledview.screen-optimisations` v1, up to 5,000 rows, no future day, none over 400 days old; replaces the same day, platform and account; 409 before 0136). Palette only, not in the sidebar. |

Middleware passes `/screen/<token>` and `/api/screen/<token>/feed` with no session (`lib/screen/paths.ts`); nothing else under `/screen` or `/api/screen`. `ClientLayout` shows no app chrome on `/screen/*`.

## Slides

Opener (live today, starting in 30 days, clients in market), live campaigns (count, top clients, campaigns per media family via `SCREEN_CHANNEL_FAMILY`), upcoming (soonest four on a journey line), publishers (two scrolling rows), pacing health (share on track, ahead, behind or over-pacing), optimisations (count, change on the week before, by platform, busiest accounts), industry news (two lead stories a slide), new business holding slide (always shown until the opportunities module ships, D2). A slide with nothing to show is skipped.

## Gotchas

- `news` and `optimisations` are optional on `ScreenSnapshot`: rows built before phase 2 have none, and a stored news item may lack `summary`.
- Meta logs an edit and the status changes that follow it separately; each counts (Luke: every change).

- Publisher count is distinct `line_items.publisher` text (case-insensitive), not `publishers.id` (C-439).
- Live is campaign dates on the published version, not line flight dates.
- Pacing counts come from the all-clients portfolio, which includes test clients. Plans with no client are kept.
- Both screen queries read `clients.is_test_client` (0112). The switch needs only marker 0135.
- `SCREEN_CHANNEL_FAMILY` is one more map to complete when a channel is added (`BLAST-RADIUS.md`).
