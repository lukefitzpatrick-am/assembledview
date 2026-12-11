# Handover: office wall screen

**Date:** 2026-12-11 · **Status: Built, merged into the next release with this pack, smoked on localhost by Luke 2026-12-11. Go-live waits on Luke (see "Go-live").**

This hands the wall screen to any Claude Code session that works on AssembledView. Read it with:

- `docs/brain/modules/wall-screen.md`: the rules, the flow, the slides and the gotchas (the durable reference; keep it current)
- `docs/superpowers/specs/2026-12-10-wall-screen-discovery.md`: the discovery, decisions D1 to D6 and the phase 2 addendum (section 7)
- `docs/brain/MAP.md` section 17 and `docs/brain/BLAST-RADIUS.md` (the `lib/screen/*` rows)

## What it is

An office TV that loops an agency overview, opened by a signed, revocable device link with no sign-in. It shows, in order:

1. **Opener:** live today, starting in the next 30 days, clients in market.
2. **Live campaigns:** count, top clients, campaigns per media family.
3. **Upcoming:** the soonest four starts on a journey line.
4. **Publishers:** two scrolling rows of publishers on live plans.
5. **Pacing health:** share on track, ahead, behind or over-pacing.
6. **Campaign results:** the four biggest live campaigns, delivered against expected, impressions, clicks, CTR and video views (added 11 Dec, Luke's "campaign details").
7. **ROAS lifts:** up to three campaigns whose ROAS rose week on week.
8. **Ads in market:** each live client's most-seen Meta or TikTok ad, top four.
9. **Optimisations:** changes our people made in Google Ads and Meta this week.
10. **Industry news:** lead stories from B&T and Mumbrella, two per slide, each with its key image.
11. **New business:** a holding slide until the opportunities module ships.

A slide with nothing to show is skipped.

## Decisions (Luke)

| # | Decision |
|---|---|
| D1 | Client names and results show. **Never a dollar amount**: no budgets, spend, revenue or media under management. Results are ratios and differences (ROAS, lifts, counts). Ads whose own image shows a product price are fine (11 Dec): D1 is about agency money, not ad content. |
| D2 | New business comes from the opportunities module once it ships. Until then the slide is a blank holding slide. |
| D3 | Board access is parked. Step 1 is the office screen only. |
| D4 | Every change a person makes in Google Ads or Meta is one optimisation, including the status changes Meta logs after an edit ("every change"). Changes by the platform, automated rules, scripts and the API are not. |
| D5 | News is each publisher's lead story with its own standfirst and key image, one or two per slide. Sources: **B&T and Mumbrella only**. Mi3 and AdNews have no working RSS feed, and Luke chose to leave them out rather than scrape their homepages (11 Dec). |
| D6 | The office TV uses its own signed, revocable link (`/screen/<link>`). |

## Architecture

- **One cron builds one snapshot.** `/api/cron/screen-snapshot` (`vercel.json`, every 15 minutes) acts from 06:00 to 19:59 Melbourne. `buildAndStoreSnapshot` (`lib/screen/store.server.ts`) reads Postgres (published versions only), the pacing portfolio snapshot, the news feeds (about hourly) and the optimisation rows. It stores one aggregate JSON row in `screen_snapshots`. From 10am, once a day, it also works out ROAS lifts and ads in market (Snowflake reads) and stores a second snapshot. Rows older than two days are deleted, and the newest row is always kept.
- **`?force=1`** builds at any hour, reads the news again and runs the daily pass at once. It still needs the cron secret.
- **The screen serves only the snapshot.** `/screen/[link]` renders `WallScreen` (a 1920x1080 stage scaled to fit, 12 s per slide). The page polls `/api/screen/[link]/feed` every 5 minutes and keeps the last good loop when offline. Ad previews load through `/api/screen/[link]/creative/[0-3]`, which serves only the ads named in the newest snapshot.
- **Money guard.** `ScreenSnapshot` (`lib/screen/types.ts`) has no money field. `assertNoMoney` refuses any snapshot with a money key or a `$`/`AUD` figure, both when it is built and when it is served.
- **Links.** Token `<id>.<HMAC>` under `SigningPurpose` `wall-screen` (`APP_SIGNING_SECRET`). No token is stored. `screen_links` holds the label, expiry and revoked state. Make, copy and revoke links at `/admin/screen-links`. Rotating `APP_SIGNING_SECRET` ends every link.
- **Switch.** `wall_screen` on Admin > Features. It needs marker `0135_wall_screen`. Off: the cron skips, the page and feed are 404 or 503, and the admin API is 409.
- **Middleware.** Only `/screen/<token>`, `/api/screen/<token>/feed` and `/api/screen/<token>/creative/<0-3>` pass with no session (`lib/screen/paths.ts`).

## Migrations

| File | Marker key | Tables | State |
|---|---|---|---|
| `db/migrations/0155_wall_screen.sql` (run file `sql/supabase/2026-12-10_0155_wall_screen_SUPABASE.sql`), Drizzle `0063` | `0135_wall_screen` | `screen_snapshots`, `screen_links` | Applied 10 Dec 2026 |
| `db/migrations/0156_screen_optimisations.sql` (run file `sql/supabase/2026-12-10_0156_screen_optimisations_SUPABASE.sql`), Drizzle `0064` | `0136_screen_optimisations` | `screen_optimisation_days` | Applied 11 Dec 2026 |

Both were written as 0135 and 0136 on `localhost` and renumbered on merge, because 0135 and 0136 on the next release are `revoke_api_role_table_privileges` and `admin_audit_log`. **The marker keys kept their old names on purpose.** They were applied under those keys, so re-running either file is a no-op. Don't rename the keys. The `wall_screen` switch checks `0135_wall_screen`.

## Environment

There are no new env vars. The screen uses:

- `CRON_SECRET`: the cron and `?force=1` (header `Authorization: Bearer <CRON_SECRET>`).
- `APP_SIGNING_SECRET`: at least 32 characters, or links can't be made ("Signing key missing").
- `BLOB_READ_WRITE_TOKEN`: ad previews (private Blob).
- The Snowflake vars: ROAS lifts and ads in market.

## Optimisations: today and the AVA swap

- **Today.** A scheduled task in Luke's Claude workspace ("Daily optimisations load", 5:35am Sydney) pulls yesterday's change history, re-pulls the day before, and writes daily counts per ad account straight into `screen_optimisation_days` (`imported_by` `claude-connector`, keeping the greater count on conflict). It uses the Google Ads and Meta connectors there. An admin can also import a file at `/admin/screen-links` (`assembledview.screen-optimisations` v1). This is known issue C-440.
- **Google Ads.** It goes through the "Assembled Media" MCC, querying each enabled client's `change_event` with `login_customer_id` set to the MCC. Calls made direct to a client account fail for some clients.
  - **Human:** `GOOGLE_ADS_WEB_CLIENT`, `GOOGLE_ADS_EDITOR`, `GOOGLE_ADS_MOBILE_APP`, `GOOGLE_ADS_BULK_UPLOAD`, `GOOGLE_ADS_RECOMMENDATIONS`.
  - **Excluded:** `GOOGLE_ADS_AUTOMATED_RULE`, `GOOGLE_ADS_SCRIPTS`, `GOOGLE_ADS_API`, `GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION`, `INTERNAL_TOOL`, `SEARCH_ADS_360`, `OTHER`.
  - The platform value is `google_ads`.
- **Meta.** It reads the ad account activity logs. A change is a person's when `actor_id` is not `0` and the actor is not `Meta`. Each status change Meta logs after an edit counts too. When throttled, the connector can return an empty list, so an empty answer is not trusted as zero.
- **Later.** An AVA capability inside AssembledView reads the change logs itself and writes the same rows with `source` `ava`. The slide and table don't change. When that ships, turn off the scheduled task and close C-440.

## ROAS lifts

A campaign shows when:

- its client has conversions on in AssembledView, with "Show revenue and ROAS" ticked and "Revenue" ticked on a purchase event, and
- the campaign ran through both weeks, its ROAS was 0.5 or more in each, and it rose at least 1%.

The numbers come from the campaign report's own loaders, so they match the report. On 11 Dec only Hema had conversion settings, with no value event, so the slide is empty. Luke chose to fill it by setting clients up, not by falling back to platform ROAS.

## Open items

1. **Ad previews don't show on localhost (investigating).** The snapshot picks the ads, and each has a `creative_preview_cache` row with a Blob path. The image route then fails. The route now logs `[screen-creative] ...` with the reason, so open `/api/screen/<link>/creative/0` and read the dev terminal. Suspects: the local Blob token can't read that private store, or an OIDC token wins over it (see `lib/creative/getPrivateBlob.ts`).
2. **Reach.** The Snowflake social facts have no reach column, so results are ROAS only.
3. **Board access.** Parked (D3).
4. **Review follow-ups:**
   - F7: there are no tests for the routes or the daily pass.
   - F10: results assume `mpSearchEnabled` is on.
   - F11: the import route checks size in characters, not bytes, and doesn't check content type.
   - F15: amounts spelled out in words ("40 million dollars") are not caught.
5. **New business.** Wire the slide to the opportunities module when it ships. Confirm its schema first.

## Go-live (Luke's steps, in order)

1. Ship the next release to `main` the usual way (redeploy is the promote).
2. Production database: 0155 and 0156 are already applied (markers `0135_wall_screen` and `0136_screen_optimisations`). Check with `SELECT key FROM migration_markers WHERE key IN ('0135_wall_screen','0136_screen_optimisations')`.
3. Vercel: confirm `CRON_SECRET` and `APP_SIGNING_SECRET` (32+ characters) are set for production.
4. Admin > Features: turn on Wall screen.
5. `/admin/screen-links`: make a link named "Office TV" and open it on the TV.

## How to test

- Unit tests: `npx vitest run lib/screen` (52 tests, including the middleware paths). `node scripts/run-tests.mjs lib/api` covers the tenant route guard.
- Typecheck: `npx tsc --noEmit`. Lint: `npx eslint components/screen lib/screen app/api/screen`.
- Build a snapshot locally (PowerShell, each line on its own):
  - `$h = @{ Authorization = "Bearer $env:CRON_SECRET" }`
  - `Invoke-RestMethod "http://localhost:3000/api/cron/screen-snapshot?force=1" -Headers $h -TimeoutSec 330`
  - Expect `status : ok` with counts for news, optimisations, results and creative, then reload the screen tab.
- UI is smoked by Luke by hand. No AI browser smoke.
