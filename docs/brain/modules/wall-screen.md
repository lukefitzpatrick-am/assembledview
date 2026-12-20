# Module: Wall screen

The office TV that loops an agency overview. Discovery and decisions D1 to D6: `docs/superpowers/specs/2026-12-10-wall-screen-discovery.md`; handover (state, go-live, open items): `docs/superpowers/HANDOVER-wall-screen-2026-12-11.md`. Phase 1 is the screen, the snapshot, the device links and the Postgres slides. Phase 2 adds results (ROAS lifts), ads in market, each news publisher's lead story, optimisations (D4) and a new business holding slide. Board access is parked (D3).

## Rules

- **No dollar amounts, ever (D1).** Client names and results show; budgets, spend, revenue and media under management never do. `ScreenSnapshot` (`lib/screen/types.ts`) has no money field. `buildScreenSnapshot` blanks any client or campaign name that carries a dollar figure, and `assertNoMoney` refuses a snapshot with a money key or value, both when it is built and when it is served.
- **Lead stories (D5, changed by Luke 10 Dec).** For each publisher in the fixed feed list `SCREEN_NEWS_FEEDS` (`lib/config/endpoints.ts`), its newest feed item from the last 72 hours: headline, the publisher's own standfirst from the feed `description` (about two sentences, WordPress tails removed), source and link. Never the article body. A headline with a dollar figure is skipped for the next story; a summary sentence with one is dropped; a link off the source's own site or not https is blanked.
- **Optimisations (D4).** `screen_optimisation_days` (0156): one row per day, platform (`google_ads`, `meta`) and ad account with the count of changes made by people. No person's name. Filled today by connector pulls (C-440). A change counts when its actor is a person: Meta `actor_id` not `0` and actor not `Meta`, application not an automated rule or script; Google change events from the web client, Editor, mobile app or bulk upload, not automated rules, scripts, recommendations or Search Ads 360. Personal ad accounts named after a person are left out of the pull.
- **Results are ratios only (D1).** `lib/screen/results.server.ts` runs the campaign report's own loaders (`loadDeliverySnapshot` on the published version with `modelProgrammaticSpend`, `loadConversionsForLines`, `conversionsByChannel(...).total.roas`) for the 7 days to Melbourne yesterday and the 7 before, only for clients with conversions on, revenue shown and a value event, and only for campaigns that ran through both whole weeks. Both weeks need ROAS 0.5 or more, so a near-empty week can't read as a huge lift. The three biggest lifts (1% or more) show; ROAS and the change leave the module, never revenue or spend.
- **Campaign results are counts and ratios only (D1).** `lib/screen/campaignResults.server.ts` reads the newest all-clients live pacing portfolio rows, keeps the campaigns in the screen's own list (published, no test clients) that are live and reporting (pace behind, on track or ahead; not ended), orders them by plan budget and takes four. For each it runs `loadDeliverySnapshot` (published version, `modelProgrammaticSpend`, campaign start to Melbourne yesterday) and keeps `planTotals` impressions, clicks and video views. Delivered against expected is the portfolio `spendPct` (the Pacing figure); CTR is clicks over impressions. Budget and spend order and pace the pick and never leave the module. Worked out once a day in the daily pass, like ROAS lifts.
- **Ad previews go through the device link.** `/api/screen/<link>/creative/<0-3>` serves the private Blob preview of the ad at that position in the newest snapshot, and nothing else; the snapshot holds platform and creative key, never a Blob path.
- **Published cut only.** `lib/screen/sources.server.ts` joins on `PUBLISHED_VERSION_JOIN_SQL` (pointer AND stamp), leaves out test clients (`is_test_client`) and cancelled plans, and selects no money column.
- **The device link is the authorisation (D6).** Token `<id>.<base64url HMAC-SHA256(key, "screen-link.<id>")>`, key from `SigningPurpose` `wall-screen` (`APP_SIGNING_SECRET`). Nothing secret is stored. `resolveScreenLink` checks the MAC, then that the `screen_links` row is not revoked or expired. Rotating `APP_SIGNING_SECRET` ends every link.

## Switch and data

- Switch `wall_screen` ("Wall screen", Admin > Features), off, `requiresMarker: "0135_wall_screen"`. Off: the cron skips, the page and feed are 404, the admin API is 409.
- Tables (0155, RLS on, no policies, no ava grant): `screen_snapshots`, `screen_links`. All reads and writes: `lib/screen/store.server.ts`.

## Flow

| Piece | Path | Does |
|---|---|---|
| Cron | `/api/cron/screen-snapshot`, `*/15 * * * *` | Acts 06:00 to 19:59 Melbourne (`?force=1` any hour, still needs the cron secret). `buildAndStoreSnapshot`: campaigns live today and starting tomorrow to today + 30, clients, distinct publisher text on live lines, and the newest all-clients live-only `pacing_portfolio_snapshots` counts (no older than 3 days; null before 0081). News (`lib/screen/news.ts`, `newsFetch.server.ts`): the feeds in `SCREEN_NEWS_FEEDS` (B&T, Mumbrella) are read when the stored copy is 55 minutes old or on `?force=1` (8 s each, a failed feed is skipped), one lead story per publisher in feed-list order. Each lead story carries a key image: the feed item's media:content, media:thumbnail, image enclosure or first img, else the article's og:image (one page read per lead story, 6 s); https only, any host, loaded by the TV straight from the publisher; when every feed fails the stored copy rides along for up to a day. Each build first stores a snapshot with the stored results and creative, so the screen never goes stale. From 10am Melbourne (after the pacing and partner ingest crons; `?force=1` any hour), when none are stored for Melbourne yesterday, results and creative are worked out and a second snapshot is stored. A failed pass keeps the stored copy; a results pass cut short at 150 s is not stored and is tried again at the next build (cron `maxDuration` 300). Creative (`creative.server.ts`): last 7 days of `V_CREATIVE_PERFORMANCE_DAILY` (Meta, TikTok) for live campaigns, ads with a cached preview, each client's most-seen ad, top four clients by impressions. Optimisations (`readOptimisationDays`, `summariseOptimisations`): the 7 days to the newest imported day against the 7 before, by platform, top five accounts (one client on both platforms shows once); null before 0136 or with nothing imported in 14 days. Deletes snapshots older than two days, keeping the newest. |
| Page | `/screen/[link]` | Server: switch, link, newest snapshot. Client `WallScreen`: 1920x1080 stage scaled to fit, 12 s per slide, polls the feed every 5 minutes, keeps the last good snapshot offline, a 404 shows "no longer active", reloads in the Melbourne 4am hour only after the feed answers 200 (offline it keeps playing), hides the cursor. |
| Feed | `GET /api/screen/[link]/feed` | `{ snapshot }`, `Cache-Control: no-store`. 404 for a bad, revoked or expired link (the TV shows "no longer active"); 503 with the switch off (the TV keeps its last loop). |
| Admin | `/admin/screen-links`, `GET\|POST /api/admin/screen-links`, `POST /api/admin/screen-links/[id]/revoke`, `POST /api/admin/screen-optimisations/import` | `requireAdmin`. Make (name, optional expiry), copy, revoke. Import an optimisations file (`assembledview.screen-optimisations` v1, up to 5,000 rows, no future day, none over 400 days old; replaces the same day, platform and account; 409 before 0136). Palette only, not in the sidebar. |

Middleware passes `/screen/<token>`, `/api/screen/<token>/feed` and `/api/screen/<token>/creative/<0-3>` with no session (`lib/screen/paths.ts`); nothing else under `/screen` or `/api/screen`. `ClientLayout` shows no app chrome on `/screen/*`.

## Slides

Opener (live today, starting in 30 days, clients in market), live campaigns (count, top clients, campaigns per media family via `SCREEN_CHANNEL_FAMILY`), upcoming (soonest four on a journey line), publishers (two scrolling rows), pacing health (share on track, ahead, behind or over-pacing), campaign results (up to four cards: client, campaign, delivered against expected, share of the flight gone, impressions, clicks, CTR, video views when any), ROAS lifts (up to three cards: change, ROAS now and the week before, client, campaign), ads in market (up to four previews with platform and impressions), optimisations (count, change on the week before, by platform, busiest accounts), industry news (two lead stories a slide, with an image band when either has an image), new business holding slide (always shown until the opportunities module ships, D2). A slide with nothing to show is skipped.

## Gotchas

- Results leave `mpSearchEnabled` at its default (on); the campaign report reads it from the version's channel flags. They agree unless a plan has search lines with that flag off.
- `assertNoMoney` catches `$` and `AUD` figures, not amounts in words ("40 million dollars").
- `results`, `campaignResults` and `creative` are optional too. An ad image can show a product price; D1 covers agency money, not ad content.
- `news` and `optimisations` are optional on `ScreenSnapshot`: rows built before phase 2 have none, and a stored news item may lack `summary` or `image`. A picture that fails to load is hidden (`ScreenImage`).
- Meta logs an edit and the status changes that follow it separately; each counts (Luke: every change).

- Publisher count is distinct `line_items.publisher` text (case-insensitive), not `publishers.id` (C-439).
- Live is campaign dates on the published version, not line flight dates.
- Pacing counts come from the all-clients portfolio, which includes test clients. Plans with no client are kept.
- Both screen queries read `clients.is_test_client` (0112). The switch needs only marker `0135_wall_screen` (migration 0155). Files 0155 and 0156 were authored as 0135 and 0136 and keep those marker keys.
- `SCREEN_CHANNEL_FAMILY` is one more map to complete when a channel is added (`BLAST-RADIUS.md`).

## Invariant detail

The full text of each `INVARIANTS.md` rule for this area, by id. `INVARIANTS.md` holds the one-line form.

### Wall screen

- **I-407** The wall screen never shows a dollar amount: no budget, spend, revenue or media under management. The snapshot has no money field, and `assertNoMoney` refuses one on build and on serve.
- **I-408** The wall screen reads only the published cut and leaves out test clients and cancelled plans. Two exceptions: its pacing counts come from the all-clients pacing portfolio, which includes test clients, and plans with no client are kept, as Data quality keeps them.
- **I-409** Wall screen news is each publisher's lead story from the fixed `SCREEN_NEWS_FEEDS` list: headline, the feed's own standfirst, source and link, never the article body. A headline with a dollar figure is skipped and a summary sentence with one is dropped.
- **I-410** Wall screen optimisations count every change a person made in Google Ads or Meta, one change one count; changes by the platforms, rules and scripts never count. Rows never name who made a change.
- **I-411** `/screen/<token>`, `/api/screen/<token>/feed` and `/api/screen/<token>/creative/<0-3>` are the only paths open with no session on a device link. The link (`SigningPurpose` `wall-screen`) is checked in the page and each route, which serve only the stored aggregate snapshot and the previews of the ads it names, never plan detail.
- **I-412** Wall screen results are ROAS ratios and their change from the campaign report's own loaders; revenue and spend never leave `lib/screen/results.server.ts`.
- **I-413** Wall screen campaign results are delivered against expected (percent), share of the flight gone, impressions, clicks, CTR and video views; budget and spend never leave `lib/screen/campaignResults.server.ts`.
