# Agency wall screen — discovery

**Date:** 2026-12-10 · **Status: Approved by Luke 2026-12-10. Phase 1 shipped and smoked 2026-12-10. Phase 2 (section 7) built and reviewed 2026-12-11; go-live waits on Luke.**
Mocks and the visual plan: https://claude.ai/artifact/42KBMYKWYiyRj8r5isYvXE (sample data throughout).

## 1. Goal

An office TV that loops an overview of the agency: what is live, what is coming, who we are buying from, how hard we are working the accounts, creative in market, standout results, pacing health, new business and industry news. Simple, on brand (05b), readable from across the floor.

## 2. Decisions taken (Luke, 2026-12-10)

| # | Decision | Effect on the build |
|---|---|---|
| D1 | Client names and results show. **No dollar amounts ever**: no budget, spend, revenue or media under management. Results are ROAS, reach, improvements and differences against target or a prior period. | The snapshot builder whitelists fields and carries no money field, so a dollar value cannot reach the screen. ROAS shows as a ratio and a change, never the revenue behind it. |
| D2 | New business comes from the new business opportunities module now in testing in AssembledView. | Slide reads that module's tables once shipped. Table and stage names are confirmed by schema inspection then, not assumed here. |
| D3 | Board access is parked. Step 1 is the office screen only; decide later whether the board needs it. | No board links or board mode in scope. A minimal admin page makes and revokes the office link (D6). |
| D4 | Every change made by a person in Google Ads and Meta counts as one optimisation. | One change, one count. Changes by automated rules, scripts and the platforms themselves are excluded. |
| D5 | News sources: B&T, Mi3, AdNews, Mumbrella. | Headline, source and link only, never article text. RSS availability per title still to be verified. |
| D6 | The office TV uses its own signed, revocable link, not an Auth0 login. | `/screen/[link]` and `screen_links` as in section 4; one line goes into `INVARIANTS.md` when built. |

## 3. Slides (11, 12 s each, ~2.5 min loop)

| Slide | Source | Status today | Confidence |
|---|---|---|---|
| Opener: live, starting in 30 days, clients in market | `media_plan_masters.published_version_id` → `media_plan_versions` campaign dates | Exists | 95% |
| Live campaigns by channel | Published versions + `line_items.channel` | Exists | 95% |
| Upcoming (next 30 days) | Published versions, start date in window | Exists | 95% |
| Live publishers | `line_items.publisher` on live published versions | Exists; `publisher` is text, mapping to `publishers.id` to verify | 70% |
| Optimisations | New: Google Ads API `change_event` + Meta ad account `activities`, nightly | New | 75% |
| Creative in market | `creative_preview_cache` + `MART.V_CREATIVE_PERFORMANCE_DAILY` (private Blob) | Exists behind `creative_performance` | 85% |
| Result of the week (ROAS, change vs target) | Snowflake Fivetran Meta / Google Ads conversion value; AVA drafts with `assembled-insight-commentary`, a person approves | Raw data exists; wall view new | 75% |
| Reach | Fivetran Meta / Google reach, per campaign, never summed across campaigns | Raw data exists | 75% |
| Pacing health | `pacing_portfolio_snapshots` (8am) | 0081 authored, not applied | 80% |
| New business | Opportunities module (D2) | In testing | 80% |
| Industry news | RSS (D5), hourly, Claude picks five and writes one "why it matters" line | New | 75% |

Published version is the pointer only (never `max(version_number)` or `campaign_status`). Test clients excluded once 0112 is applied.

## 4. Architecture (proposed)

- **Inside AssembledView**, not a separate app: data, crons, Blob, brand tokens and AVA are already there.
- **One cron** `/api/cron/screen-snapshot` (`assertCronSecret`), every 15 minutes, acting 06:00–19:59 Melbourne (its own hour check), with a nightly branch for change logs and news in later phases. One new cron, not four (the project already runs 32).
- **`screen_snapshots`** (new table): one aggregate JSON per build, last good row served. No dollar fields, no plan detail, no ids.
- **Screen route** `/screen/[link]`: renders 1920×1080, scales to any TV, polls the feed every 5 minutes, reloads at 04:00, keeps the last good loop offline, shows "Updated h:mm" on every slide, hides the cursor.
- **Office device link** (`screen_links`, new table): one named, signed, revocable link for the TV, using `APP_SIGNING_SECRET` with a new `SigningPurpose` (`wall-screen`). The token is the row id plus its HMAC, so nothing secret is stored. This avoids an Auth0 session that expires on a kiosk. The route and feed check the link themselves; middleware gets a `/screen/*` public pattern. This is a new non-tenant audience that serves only the snapshot; approved as D6, and it gets one line in `INVARIANTS.md` when built.
- **Change logs** (new table, e.g. daily counts by platform, account, category, actor type): needs a Google Ads developer token on the MCC and a Meta system user with read access across client ad accounts. Google keeps change events for a limited recent window, so ingest nightly.
- **Creative images**: chosen previews copied to a screen-only Blob path served through the link-checked route; never a platform URL.
- **Switch** `wall_screen` on the Admin Features page.
- **Hardware**: small mini PC behind the TV running Chrome in kiosk mode, opening the office link at boot, screen sleep out of hours over HDMI-CEC. Streaming sticks stutter on animated slides. Confidence 80%.

The Google Ads, GA4 and Meta MCPs are for Claude in chat, not the runtime. They fit the weekly result-of-the-week draft, which a person approves.

## 5. Phases

0. This discovery file, approved by Luke.
1. Screen shell, snapshot cron, office link, Postgres slides (opener, live, upcoming, publishers, pacing health), kiosk setup.
2. Results and creative (Snowflake, creative preview cache), with D1 enforced in the snapshot whitelist.
3. Optimisations (Google change events, Meta activities) per D4.
4. News (D5) and new business (D2).

Each phase ends with an independent review and `npm run test:all` once. Migrations are authored only (`db/migrations/`), with `db/schema/*.ts`, `DATA-MODEL.md` and `db/README.md` updated in the same commit.

## 6. Open items

- RSS feeds checked 11 Dec 2026: B&T and Mumbrella work; Mi3 and AdNews publish no working feed and are left out (Luke: no homepage scraping).
- Confirm Google Ads developer token / MCC access and a Meta system user with read access.
- Confirm `line_items.publisher` → `publishers.id` mapping for the publisher count.
- Opportunities module schema, once shipped.

## 7. Phase 2 addendum (2026-12-10, after the phase 1 smoke)

Luke asked for news, optimisations, results and a new business slide next. Phase order changes to suit.

| Piece | Plan | State | Confidence |
|---|---|---|---|
| News (D5, changed by Luke 10 Dec) | Each publisher's lead story with a short summary, two to a slide. Lead = the newest item in its feed (the homepage hero isn't in the feed, and scraping homepages breaks when they change). Summary = the publisher's own standfirst from the feed, about two sentences, never the article body. A headline with a dollar figure is skipped; a summary sentence with one is dropped (D1). | Built. B&T feed confirmed by Luke; the other three to confirm. | 85% |
| New business (D2) | Holding slide, "New business, coming soon", until the opportunities module ships. | Built. | 95% |
| Optimisations (D4) | Luke, 10 Dec: use the Google Ads and Meta connectors in Claude for now; an Ava capability replaces them later. Claude pulls the change logs and counts changes made by people per day and ad account (every change, Luke); an admin imports the file on `/admin/screen-links` into `screen_optimisation_days` (0136). The Ava reader later writes the same rows. | Built; Meta pull works, Google connector reconnected. | 85% |
| Results | Option A, approved by Luke 11 Dec ("build those"). Daily, the three biggest ROAS lifts week on week from the campaign report's loaders. | Built; check against two clients' campaign reports before go-live. | 85% |
| Creative | Ads in market: each live client's most-seen Meta or TikTok ad of the last 7 days with a cached preview, top four. Images through the device link only. | Built. Ad images may show product prices (D1 open point for Luke). | 85% |

### Results options

The warehouse has purchase revenue for clients whose conversions switch is on (`MART.VW_CONVERSION_DAILY`, chosen events with `include_value`), and spend in the pacing facts. ROAS shows as a ratio and its change, never the revenue or spend behind it (D1). Reach is not in the warehouse: the social facts have no reach column, so reach waits on a mart change.

- **A (recommended): reuse the campaign report numbers.** Once a day, the first build after 06:00 runs the same loaders the campaign report uses (`loadConversionsForLines` plus report spend) for each live campaign of a client with purchase value tracked, last 7 days against the 7 before. The slide shows the three biggest ROAS improvements, for example "4.2x ROAS, up 18% on last week". Same number the client sees in their report.
- **B: one Snowflake query.** Revenue and spend joined by line item in one read. Faster, but a second ROAS calculation that can disagree with the client report.

What raises confidence to 90%: the names of one or two clients with conversions on and purchase value tracked, to check the slide's ROAS against their campaign report, and a timing run of option A inside the cron limit (now 300 seconds, with a 150 second budget for the results pass).
