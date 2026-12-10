# Module: Wall screen

The office TV that loops an agency overview. Discovery and decisions D1 to D6: `docs/superpowers/specs/2026-12-10-wall-screen-discovery.md`. Phase 1 is the screen, the snapshot, the device links and the Postgres slides. Phase 2 adds industry news and a new business holding slide. Results, optimisations and creative come later. Board access is parked (D3).

## Rules

- **No dollar amounts, ever (D1).** Client names and results show; budgets, spend, revenue and media under management never do. `ScreenSnapshot` (`lib/screen/types.ts`) has no money field. `buildScreenSnapshot` blanks any client or campaign name that carries a dollar figure, and `assertNoMoney` refuses a snapshot with a money key or value, both when it is built and when it is served.
- **Headlines only (D5).** News is headline, source and link from the fixed feed list `SCREEN_NEWS_FEEDS` (`lib/config/endpoints.ts`), never article text. A headline with a dollar figure is dropped; a link off the source's own site or not https is blanked.
- **Published cut only.** `lib/screen/sources.server.ts` joins on `PUBLISHED_VERSION_JOIN_SQL` (pointer AND stamp), leaves out test clients (`is_test_client`) and cancelled plans, and selects no money column.
- **The device link is the authorisation (D6).** Token `<id>.<base64url HMAC-SHA256(key, "screen-link.<id>")>`, key from `SigningPurpose` `wall-screen` (`APP_SIGNING_SECRET`). Nothing secret is stored. `resolveScreenLink` checks the MAC, then that the `screen_links` row is not revoked or expired. Rotating `APP_SIGNING_SECRET` ends every link.

## Switch and data

- Switch `wall_screen` ("Wall screen", Admin > Features), off, `requiresMarker: "0135_wall_screen"`. Off: the cron skips, the page and feed are 404, the admin API is 409.
- Tables (0135, RLS on, no policies, no ava grant): `screen_snapshots`, `screen_links`. All reads and writes: `lib/screen/store.server.ts`.

## Flow

| Piece | Path | Does |
|---|---|---|
| Cron | `/api/cron/screen-snapshot`, `*/15 * * * *` | Acts 06:00 to 19:59 Melbourne (`?force=1` any hour, still needs the cron secret). `buildAndStoreSnapshot`: campaigns live today and starting tomorrow to today + 30, clients, distinct publisher text on live lines, and the newest all-clients live-only `pacing_portfolio_snapshots` counts (no older than 3 days; null before 0081). News (`lib/screen/news.ts`, `newsFetch.server.ts`): the four feeds are read when the stored copy is 55 minutes old (8 s each, a failed feed is skipped), the last 48 hours, one per source in turn, at most five; when every feed fails the stored copy rides along for up to a day. Deletes snapshots older than two days, keeping the newest. |
| Page | `/screen/[link]` | Server: switch, link, newest snapshot. Client `WallScreen`: 1920x1080 stage scaled to fit, 12 s per slide, polls the feed every 5 minutes, keeps the last good snapshot offline, a 404 shows "no longer active", reloads in the Melbourne 4am hour only after the feed answers 200 (offline it keeps playing), hides the cursor. |
| Feed | `GET /api/screen/[link]/feed` | `{ snapshot }`, `Cache-Control: no-store`. 404 for a bad, revoked or expired link (the TV shows "no longer active"); 503 with the switch off (the TV keeps its last loop). |
| Admin | `/admin/screen-links`, `GET\|POST /api/admin/screen-links`, `POST /api/admin/screen-links/[id]/revoke` | `requireAdmin`. Make (name, optional expiry), copy, revoke. Palette only, not in the sidebar. |

Middleware passes `/screen/<token>` and `/api/screen/<token>/feed` with no session (`lib/screen/paths.ts`); nothing else under `/screen` or `/api/screen`. `ClientLayout` shows no app chrome on `/screen/*`.

## Slides

Opener (live today, starting in 30 days, clients in market), live campaigns (count, top clients, campaigns per media family via `SCREEN_CHANNEL_FAMILY`), upcoming (soonest four on a journey line), publishers (two scrolling rows), pacing health (share on track, ahead, behind or over-pacing), industry news (phase 2), new business holding slide (always shown until the opportunities module ships, D2). A slide with nothing to show is skipped.

## Gotchas

- `news` is optional on `ScreenSnapshot`: rows built before phase 2 have none.

- Publisher count is distinct `line_items.publisher` text (case-insensitive), not `publishers.id` (C-439).
- Live is campaign dates on the published version, not line flight dates.
- Pacing counts come from the all-clients portfolio, which includes test clients. Plans with no client are kept.
- Both screen queries read `clients.is_test_client` (0112). The switch needs only marker 0135.
- `SCREEN_CHANNEL_FAMILY` is one more map to complete when a channel is added (`BLAST-RADIUS.md`).
