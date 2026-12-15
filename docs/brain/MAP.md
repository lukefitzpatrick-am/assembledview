# MAP — sections and hierarchy

- **Retired switches (FS1, finance, billing and plan):** the rules behind the keys listed at the top of `INVARIANTS.md` always hold. A mention below of one of those keys being on or off is history: the on behaviour is the only one.

The routing table for the whole app. Find your section, open the files it lists, stop reading. Every path is real and verified on `localhost` @ `39ed2590`.

## Layer hierarchy (what sits on what)

```
L0  PLATFORM      Vercel (project avmediaplan, regions iad1/syd1/sin1) · 18 crons
L1  IDENTITY      Auth0 v4 → middleware.ts (authN only) → lib/rbac.ts (roles) → per-route gates
                  (lib/auth0.ts `auth0.getSession` applies an admin's View as client overlay: lib/auth/viewAs.ts)
L2  DATA          Supabase Postgres (Sydney) via Drizzle  db/  ← system of record
                  Snowflake ASSEMBLEDVIEW.MART.*         lib/snowflake/  ← delivery facts, read-only
                  Snowflake ASSEMBLEDVIEW.RAW.PARTNER_*  ← partner file ingest writes (no UPDATE)
                  Vercel Blob                            ← exports, creative, reports, sheets, plan documents
L3  DOMAIN LIB    lib/<domain>/  ← all business rules. Nothing in app/ or components/ may re-derive them.
L4  API           app/api/**/route.ts  (197 handlers) ← own auth + own tenant check, always
L5  UI            app/**/page.tsx (70) → components/<domain>/
L6  ASSISTANT     AVA reads L2–L4 through a tool registry; never bypasses a gate
```

Rule of direction: **L5 never talks to L2.** A page calls an API route or a server helper; the route calls a `lib/` function; the lib function calls `db/`. Any shortcut through that chain is the bug.

## Section index

| # | Section | Entry route | UI | Domain lib | API prefix | Primary tables |
|---|---|---|---|---|---|---|
| 1 | [Media plans](#1-media-plans) | `/mediaplans` | `components/media-containers/`, `components/mediaplans/` | `lib/mediaplan/`, `lib/mediaplans/`, `lib/data/`, `lib/campaignSetup/`, `lib/campaignPath/` | `/api/mediaplans`, `/api/media_plans`, `/api/plans`, `/api/campaigns/setup` | `media_plan_masters`, `campaign_setups`, `campaign_step_marks`, `media_plan_versions`, `line_items`, `schedule_months`, `campaign_follows` |
| 2 | [Finance & billing](#2-finance--billing) | `/finance` | `components/finance/`, `components/billing/` | `lib/finance/`, `lib/billing/`, `lib/xero/` | `/api/finance`, `/api/billing-overrides` | `finance_periods`, `finance_run_items`, `finance_billing_*`, `billing_partner_packs`, `billing_partner_pack_items`, `billing_revisions`, `billing_above_plan_reasons`, `xero_*` |
| 3 | [Pacing & delivery](#3-pacing--delivery) | `/pacing` | `components/pacing*/` | `lib/pacing/`, `lib/snowflake/`, `lib/delivery/` | `/api/pacing` | Snowflake `MART.*` + `line_items` |
| 4 | [Client dashboards](#4-client-dashboards) | `/dashboard/[slug]` | `components/dashboard/`, `components/charts/` | `lib/dashboard/`, `lib/charts/`, `lib/spend/`, `lib/campaign-read/` | `/api/dashboard`, `/api/campaign-reads` | `media_plan_*`, `schedule_months`, `campaign_insights`, `campaign_reads` |
| 5 | [KPI](#5-kpi) | (inside plan + pacing) | `components/kpis/` | `lib/kpi/` | `/api/kpis` | `campaign_kpi`, `client_kpi`, `publisher_kpi` |
| 6 | [Trafficking & creative](#6-trafficking--creative) | `/creative`, `/mediaplans/mba/[mba]/trafficking` | `components/creative/`, `components/trafficking/` | `lib/naming/`, `lib/creative/` | `/api/creative-assets`, `/api/naming` | `creative_asset` |
| 7 | [Publishers & specs](#7-publishers-specs--ingest) | `/publishers` | `components/specs/`, `components/ingest/` | `lib/publisher/`, `lib/specs/` | `/api/publishers`, `/api/admin/ingest` | `publishers`, `publisher_profiles`, `publisher_value_synonyms`, `publisher_specs`, `ingest_*`, `line_item_panels` |
| 8 | [Clients](#8-clients) | `/client` | `components/client-hub/`, `components/client-dashboard/` | `lib/clients/`, `lib/clientOnboarding/` | `/api/clients`, `/api/clients/[id]/platform-accounts`, `/api/clients/[id]/fee-rates`, `/api/clients/[id]/onboarding`, `/api/clients/setup`, `/api/admin/onboarding-templates`, `/api/platform-accounts/advertisers` | `clients`, `client_domains`, `client_platform_accounts`, `client_fee_rates`, `client_setups`, `client_onboarding_template_items`, `client_onboarding_items` (0168) |
| 9 | [Codex](#9-codex-tasks-time-meetings) | `/tasks` | `components/tasks/` | `lib/codex/`, `lib/fireflies/`, `lib/myhours/` | `/api/codex` | `tasks`, `client_notes`, `team_members`, `ava_*_proposals`, `time_entries`, `codex_saved_views`, `codex_projects`, `codex_sections`, `task_followers`, `task_attachments`, `codex_notifications` (0118), `codex_links` (0127), `codex_m365_connections` (0128), `codex_notes`, `codex_note_versions`, `codex_note_comments`, `codex_decisions`, `codex_thread_messages`, `codex_thread_followers` (0129) |
| 10 | [Scopes of work](#10-scopes-of-work) | `/scopes-of-work` | (page-local) | `lib/scopes/` | `/api/scopes-of-work` | `scope_of_work` |
| 11 | [Planning tools](#11-planning--insights) | `/tools/behavioural-planner`, `/insights` | `components/planning/`, `components/insights/` | `lib/planning/`, `lib/insights/` | `/api/planning`, `/api/insights` | `planning_audiences`, `planning_audience_uploads`, `planning_uploaded_audiences`, `campaign_insights` |
| 12 | [Knowledge hub](#12-knowledge-hub) | `/knowledge` | `components/learning/` | `src/lib/learning/`, `src/data/learning/` | — | none (file-driven) |
| 13 | [AVA](#13-ava) | floating widget | `components/ava/`, `components/ChatWidget.tsx` | `lib/ava/`, `src/ava/` | `/api/chat-v2` | reads most, writes few |
| 14 | [Admin & M365](#14-admin--m365) | `/admin/*` | `components/admin/`, `components/best-practice/` | `lib/m365/`, `lib/ops/` | `/api/admin` | `m365_provisioning_log`, `m365_links` (0143, 0147, 0149), `m365_folder_templates` (0148), `media_container_best_practice` |
| 15 | [Roz (Site Watch)](#15-roz-site-watch) | `/site-watch` | — | `lib/siteWatch/` | `/api/cron/site-watch-*` | `site_watch_sites`, `site_watch_runs`, `site_watch_pages`, `site_watch_changes` (0122) |
| 16 | [Data quality queue](#16-data-quality-queue) | `/data-quality` (opens `/sources`; + `/queue`, `/relabel`) | `components/dataQuality/` | `lib/dataQuality/` | `/api/data-quality` | `data_quality_items`, `data_source_arrivals`, `data_source_ignored_names` |
| 17 | [Wall screen](#17-wall-screen) | `/screen/[link]` (device link, no sign-in), `/admin/screen-links` | `components/screen/` | `lib/screen/` | `/api/screen`, `/api/admin/screen-links`, `/api/cron/screen-snapshot` | `screen_snapshots`, `screen_links` (0135), `screen_optimisation_days` (0136) |
| 18 | [New business](#18-new-business) | `/new-business` | `app/new-business/_components/` | `lib/newBusiness/` | `/api/new-business` | `opportunities`, `opportunity_stage_events` (0162) |
| 19 | [Fixes and features](#19-fixes-and-features) | `/admin/fixes-and-features` | (page-local) | `lib/workStatus/` | `/api/admin/work-status`, `/api/cron/work-status` | `work_status_items`, `work_status_runs` (0171) |

---

## 1. Media plans

The heaviest section in the app. Everything else consumes its output.

**Routes** `/mediaplans` (list) · `/mediaplans/create` · `/mediaplans/mba/[mba_number]/edit` · `.../creative` · `.../trafficking` · legacy `/mediaplans/[id]/edit` (redirects)

**The two big pages are twins.** `app/mediaplans/create/page.tsx` (9,121 lines) and `app/mediaplans/mba/[mba_number]/edit/page.tsx` (13,771 lines). A change to one almost always needs the same change to the other. This is the single most common source of half-shipped features.

**Channel system** — 20 channels, enum `line_channel` in `db/schema/enums.ts`:
`television radio cinema newspaper magazines ooh prog_display prog_video prog_audio prog_bvod prog_ooh digi_display digi_video digi_audio digi_bvod social search influencers integrations production`

Adding or altering a channel touches, at minimum:
- `db/schema/enums.ts` (enum) + a migration
- `db/schema/lineItemAttrs.ts` (per-channel zod for `line_items.attrs`)
- `lib/api/media-containers.ts` (`MEDIA_CONTAINER_ENDPOINTS`; delivery snapshot uses `fetchAllPlanLineItemsForDelivery`)
- `lib/data/planShapes.ts` (`CHANNEL_ENDPOINT_TO_CHANNEL`, `BURSTS_FIELD_AS_BURSTS`)
- `lib/mediaplan/expertChannelMappings.ts` (8,434 lines) + `expertGridChannelConfig.ts` + `containerChannelConfig.ts`
- `components/media-containers/<Channel>Container.tsx` + `ExpertGrid.tsx`
- both twin pages
- naming (`lib/naming/`), KPI (`lib/kpi/`), pacing suffix maps (`lib/pacing/`)

`BLAST-RADIUS.md` carries the full ~12-map list. Complete all of them or the channel half-works.

**Money.** `lib/money` is cents (`toCents`, half-up away from zero), the money parser, CPM/CPC/CPV/CTR/CPA rates, and `lineTotals` / `campaignTotals`. Fee maths stays in `lib/mediaplan/burstAmounts.ts`. `check:money-inline` ratchets other inline money maths.

**Workbook.** `lib/docs/mediaPlanWorkbook.ts` builds every draft and published media plan workbook. It is the only production caller of `generateMediaPlan`. Published ad serving on that workbook is the sum of frozen `adservingCents`. A clean file is the published version's stored object.

**Save path** `POST /api/plans/save` (409 `STALE_BASE_VERSION` when `tipVersionIdAtLoad` is set and the published pointer has moved; `baseVersionId` names the fork source and is not in that guard) → `lib/data/savePlan.ts` → one transaction writing `media_plan_versions` + `line_items` + `schedule_months` + `mba_fee_snapshots`. VP-1 (`0069`/`0070` AUTHOR ONLY): `published_version_id` must be NULL or point at `published_at` set; required order is R1 live in production, then 0070, then 0069. CREATE CONSTRAINT TRIGGER does not scan existing rows, so 0070 stamps the 12 C-113 pointers before the constraint is installed. Do not apply 0069 until the stamping writer is live. After that commit, when `ingestStageId` is present, `completeStagedIngestAfterSave` writes panels / `ingest_runs` / retain — never inside `savePlanVersion`. After a **publish** commit, `runPublishDocumentsBestEffort` regenerates MBA PDF / Media Plan / AA (Blob + jsonb) beside `markRunItemsStaleOnPublish`; failure is named on `documents` and the Generate documents modal step and never rolls back. Working drafts live in `plan_working_drafts` (unique `(master_id, user_id)`; identity email else `sub`, never `"unknown"`). `NEXT_PUBLIC_PLAN_DRAFTS` gates autosave chrome; persistence + offer are always on. **0071 AUTHOR ONLY** deletes the nine live rows at go-live (no `campaign_status` update); recovery JSON via `npm run drafts:export`. Presence (`plan_presence`, GET/POST `/api/plans/presence`) is who else has the edit page open — information, not a lock; same identity helper; 0064 AUTHOR ONLY. Published MBA / media-plan / AA files are private Vercel Blob objects (`plans/{mba}/v{n}/{kind}/{filename}`) plus jsonb pointers on the version (`mba_pdf_file` / `media_plan_file` / `aa_media_plan_file`); `POST /api/mediaplans/versions/[id]/documents` writes an upload after publish; admin `POST /api/mediaplans/versions/[id]/documents/regenerate` rebuilds from persisted rows (`lib/docs/buildMediaItemsFromPersisted.ts` + `buildMbaFromPersisted`) and writes the same columns with `source: "regenerated"`. `POST /api/mediaplans/draft-documents` is a publish dry-run: the posted save body renders a stamped DRAFT MBA or Media Plan and writes nothing.

**Read path** `GET /api/mediaplans/mba/[mba_number]` (1,588 lines) → `lib/data/readMbaPlanDetail.ts`. One query set, no fallback: a failure is a 500 `PLAN_DETAIL_POSTGRES_FAILED`, deliberately.

**Follow a campaign** (0138): staff follow a campaign by MBA (`campaign_follows`, login email). `lib/campaignFollows/store.server.ts` holds the one read other areas call to rank or filter (`listFollowedMbas`). Routes `GET /api/mediaplans/follows` and `GET`/`PUT`/`DELETE /api/mediaplans/mba/[mba_number]/follow`, staff only. UI: the Follow button in the edit page header and the star column on `/mediaplans`, which lists followed campaigns first. Clients never follow and never see followers.

**Legacy shape shim** — `lib/data/planShapes.ts` reassembles a consolidated `line_items` row back into the old per-channel object so older consumers stay byte-compatible. Do not delete it without retiring every consumer.

→ `modules/media-plans.md`

## 2. Finance & billing

**Routes** `/finance` with section children: `home` `investment` `invoicing` `billing-partner` `owed` `in-xero` `periods` `costs` (`accruals`, `client-pays`, `invoices`) `forecasting` `reports/invoiced-vs-expected` `reports/plan-reconciliation` `reports/true-up` (switch true_up) `month-end` (switch finance_month_end) `owners` `xero` (`matches`) · `/finance/forecast/snapshots/variance` · `/finance/receivables` · `GET /api/finance/billing-partner` · `POST /api/finance/billing-partner/packs` · `POST /api/finance/billing-partner/packs/[id]/sent` · `GET /api/finance/billing-partner/packs/[id]/download` · `GET /api/plans/aa-sent-baseline` · `/api/finance/billing-revisions` (`GET`, `context`, `preview`, `apply`, `[id]/undo`; switch billing_revisions) · `GET /api/finance/reports/true-up` (switch true_up) · `/api/finance/true-up` (`preview`, `apply`, `undo`, `notes`, `notes/[id]`, `links`, `links/[id]`, `billing-timing`, `run`; switch true_up_actions) · `GET /api/finance/month-end` · `POST /api/finance/month-end/signoff` (switch finance_month_end) · `GET /api/cron/true-up` (switch true_up_cron) · `POST /api/finance/billing/above-plan-reason` (switch billing_above_plan_hold)

**Two data access styles live here.** Most of the app uses the Drizzle query builder. Finance periods, run items, notifications and Xero matching are reached with `sql` tagged templates instead — `finance_periods`, `finance_run_items`, `app_notifications`, `xero_contact_links`, `xero_invoice_matches`, `xero_match_month_metrics` (and `plan_working_drafts` / `plan_presence` in media plans). See `lib/finance/periods/postgresStore.ts`. All of them **are** mirrored in `db/schema/`, so the types are there if you want them; migrating the callers to the query builder is a separate decision, not a gap. Pre-merge: `npm run db:drift` against the applied database before any `db/schema/*.ts` handover — the mirror is live code (Drizzle selects every named column).

**Money law** — integer cents everywhere in the plan core (`*_cents`). `numeric` in ported finance tables. Fee is a slice of gross, never `net × fee%`, and only `lib/mediaplan/burstAmounts.ts` computes it. Sections SQL published cut is `PUBLISHED_VERSION_JOIN_SQL` (pointer AND stamp); `relevantPlanVersions` is still the watermark family.

**Client invoices.** `resolveInvoiceClient` in strict mode (contact link, alias or MBA, never a fuzzy name). The client list is `GET /api/dashboard/[slug]/invoices`. The overdue notice on the client dashboard is derived at render and is not stored. The weekday overdue digest is internal (`GET /api/cron/overdue-digest`). `overdue_digest_sends` is 0093, applied.

**Reports.** Monthly campaign reports are internal. The monthly enqueue and worker crons are retired (Q556): an admin queues a month and presses Generate now on `/admin/reports`, and nothing emails a digest. Monthly inserts name `kind <> 'on_demand_deck'` on the conflict target. The worker claim and the 30-minute stuck reset skip that kind. `/admin/reports` lists a month and can generate one row. It does not email. `report_runs` and `report_digest_sends` are 0095, applied. `0097` is applied: `requested_by_email`, a partial unique index for every kind other than `on_demand_deck`, and one in-flight `on_demand_deck` per MBA and period start. `0099` is authored and not applied: `detail_level` is `channel`, `line_item` or `ad_group` (default `channel`), and the in-flight index includes it once applied. The monthly cron does not set it. Do not SELECT `detail_level` until 0099 is applied (C-76). `POST /api/reports/on-demand` returns `{ runId, status }` and builds in `after()`. `buildDeckForRun` calls `runDeckSkill` when `DECK_RENDERER` is exactly `skill`, and otherwise `generateCampaignReportForMba`. The skill load skips commentary. A skill throw, the $0.60 cap, or 240 seconds rebuilds the Node deck with commentary and stores note `Basic layout: …` plus the failing step's command and the first 1,000 characters of stderr. The monthly worker does not read that flag. `GET /api/reports/on-demand?mbaNumber=&kind=` returns the latest run for that MBA and window when it is under 24 hours old. Review & Report posts the job, polls every 5 seconds, and stops at generated, failed, or 6 minutes. `/admin/reports` lists `on_demand_deck` rows asked for in that Sydney month, with who asked, status, note and download. Generate now stays on the monthly rows. `GET /api/cron/on-demand-decks` runs every 5 minutes.

**Billing-record writes** go through `lib/data/writeFinance.ts` (Postgres, `invoice_key`, never `xero:`). Approve / unapprove are the per-row invoicing writers. Send to accounts (`POST /api/finance/send-to-accounts`) is the only `exported_at` writer. Clear for issue (`POST /api/finance/clear-for-issue`) emails the clearance report and writes one `finance_edits` row; it does not stamp export. The mark-exported and unmark-exported 410 routes were deleted in B9. PATCH-by-id is field-allowlisted (notes, PO, payment, status, invoice date, campaign name — not `total` / `billed*` / lifecycle stamps). Line-item delete freezes on parent `approved_at` in SQL (`APPROVED_FROZEN`). Unapprove `ok` is `errors.length === 0`. Approve POST is keys + month; the snapshot is composed server-side (same GET path). Xero ingest is the only writer of `xero:` keys. `finance_edits` audit rows insert Postgres via `writeFinanceAuditEdits` (same transaction as approve / unapprove / mark-exported / unmark-exported when that caller already has one). `POST /api/finance/edits` and fee-snapshot resnapshot still POST Xano. Internal finance money is **ex-GST**; Xero Total stays on `xero_ar_*` / `xero_ap_*` only.

**Invoice PDFs** `GET /api/finance/invoices/[xeroInvoiceId]/pdf` (AR, `assertClientAccess`) and sibling `GET /api/finance/bills/[xeroInvoiceId]/pdf` (AP, admin) proxy private Blob reads via `getPrivateBlob`. Never href the blob URL.

**Crons** `finance-pre-run`, `finance-run` (19:00 and 20:00 UTC), `finance-lock` (12:59/13:59 UTC), `xero-sync-invoices` (00:15 UTC), `xero-sync-import` (00:30 UTC), `xero-sync-contacts` (00:45 UTC), `xero-sync-pdfs` (hourly at :00 UTC), `billing-partner-pack` (06:00 UTC on the 17th; switch `billing_partner_pack_job`; builds the AA draft pack once per month, sends nothing), `billing-partner-reminders` (21:30 UTC daily; acts on the Melbourne 10th, 15th and 17th). `/api/cron/xero-sync` returns 410 for one release. `snapshot-checksum` (Mon 03:00 UTC).

→ `modules/finance-billing.md`

## 3. Pacing & delivery

**Routes** `/pacing/(shell)/` → `today` (default; `/pacing` redirects here; rule-based action list, `lib/pacing/lines/lineIssues.ts`) `lines` (All lines, one grid grouped by campaign with the Channel filter) `channels` (By channel, Q182: one table card per channel, `LineTable`) `campaign/[mba]?line=&from=` (campaign overview, Q184: tiles, campaign chart, what to do in order, every line; reads `/api/pacing/lines` and the campaign route's daily rows, no new API; `lib/pacing/lines/campaignOverview.ts`) `line/[lineItemId]?mba=` (line deep dive: tiles, cumulative and daily charts with a table view, KPI chips, platform breakdown; reads `/api/pacing/lines` and the campaign route's daily rows, no new API) `campaigns` (was `portfolio`) `data-issues` (admin: unmatched delivery + search orphans) · `admin/relabels` redirects to `/data-quality/relabel` (Q454; `unmapped-placements` redirects to its Unmapped tab) · retired `portfolio` `overview` `direct` `programmatic` `social` `search` `ad-serving` `admin/orphans` pages only redirect (`lib/pacing/lines/oldPacingRoutes.ts`, query kept, Channel filter added) · `GET|POST /api/pacing/line-actions` + `POST /api/pacing/line-actions/[id]/undo` (Mark as actioned, Q158, `pacing_line_actions` 0140) · `POST /api/pacing/page-opens` (Q161, `pacing_page_opens` 0141) · `GET /api/pacing/my-campaigns` (Q152, followed plus owned, plus those clients' other published campaigns) · `GET /api/pacing/my-clients` (Q372, client ids of those campaigns, for the sidebar) — all three staff only (`requirePacingStaff`: admin, not client) · `GET /api/pacing/lines` (every listed line as `LineCardModel` + `mediaType`, built by `buildPacingLines` from the same sources and campaign expected as the portfolio build; `maxDuration` 300) · `GET /api/pacing/portfolio` (daily snapshot `pacing_portfolio_snapshots`; cards / expandable table UI on `/pacing/campaigns`, layout in `pacing.portfolioLayout`) · `GET /api/pacing/campaign/[mba]` (per-MBA overlay; `?campaign=` reopens; payload includes `scenarioLines`) · `GET|POST /api/pacing/scenarios` (saved planner runs; `pacing_scenarios` 0084 AUTHOR ONLY) · `GET /api/admin/unmapped-delivery` (Unmapped tab, every channel, `unmapped_delivery` switch) · `GET /api/pacing/relabels` `GET /api/pacing/relabels/match` (RL2 Match tab: `?client=` or `?mba=`, `&fresh=1`) `POST /api/pacing/relabels/preview` `POST /api/pacing/relabels/apply` (client alias tick: `client_alias_on_relabel` switch, S5c) `GET /api/pacing/relabels/[id]` `POST /api/pacing/relabels/[id]/revert` (`requireRelabelAccess`, staff not admin; audit `delivery_relabels` 0085 AUTHOR ONLY; UI `/data-quality/relabel`) · delivery relabel engine `lib/pacing/relabel` (generalises orphan assign across channels) · channel tabs share `LinePacingCard` + `pacing.<channel>Layout` (default cards) + `deliveryStatusFromPct` tiles · cron `/api/cron/pacing-portfolio` (`0 21,22 * * *` and `30 21,22 * * *` `?retry=1`; only the run in the Melbourne 08:00 hour acts, so 08:00 and 08:30 Melbourne all year) · cron `/api/cron/relabel-drift` (`15 21 * * *`, 07:15 Melbourne; `relabel_drift_snapshots` 0086 AUTHOR ONLY) · what-if math is `lib/pacing/scenario` (pure; shared by planner UI and AVA) · planner overlay is `ScenarioPlannerPanel` from every card, the detail header, and the AVA Scenario tab · AVA chat is `run_scenario` + `assembled-scenario-planner` (offered on `/pacing/*` and `/dashboard/*`)

**Shape** Snowflake fact tables joined to plan line items on `line_item_id`. Facts: `MART.PACING_FACT`, `MART.SEARCH_PACING_FACT`, `MART.SOCIAL_PACING_FACT`, `MART.FIXED_COST_*_FACT`. Social dashboard and `/pacing/social` read `SOCIAL_PACING_FACT` (Meta / TikTok / Reddit / Pinterest via `classifySocialPacingPlatform`); programmatic + CM360 stay on `PACING_FACT`. The plan side is pushed into `MART.XANO_LINE_ITEMS_SNAPSHOT` nightly by `/api/cron/xano-line-item-sync` (19:00 UTC) — the table keeps its historic name; the source is Postgres (`lib/snowflake/syncPgLineItems.ts`). There is no source switch (B6).

**Two laws.** `PacingStatus` ladder order mirrors the Snowflake view — never reorder. Campaign-delivery Ahead / Behind / On track is `lib/pacing/deliveryStatusFromPct.ts` (same `PACING_STATUS_THRESHOLDS`: behind below 90, on track 90–110, ahead above 110; ≥115 maps to Ahead). Over-pacing at 115 is `statusFromExpectedPct`. Do not reorder the admin ladder. Direct digital CM360 spend is `estimateDirectDigitalSpend` (plan rate, capped, `spendMode: estimated`; fee-inclusive budgets with no media amount use net media from `mba_fee_snapshots`). Fixed-cost lines take REPORTED_SPEND and that replaces the estimate. Programmatic CM360 carries no platform spend UNLESS `delivery_source_map.derive_spend_from_plan`, labelled modelled. That flag stays off for Direct Booked Digital. `lib/pacing/ad-serving/*` and `lib/pacing/overview/mapOverviewItems.ts` keep count-only row shapes (CM360 verification, plus partner-reported counts for a Channel Factory Digital Video line, marked `deliverySource`). Programmatic Display/Video/OOH keep a line when `delivery_source_map` has an active row (`lib/delivery/deliverySourceMap.ts` until 0063 is applied). `partner_file` + `prog_ooh` consumes PACING_FACT `Programmatic - OOH` (`snowflakeChannelsForDeliverySource`); Vistar/Broadsign are the `0077` seed. `fixedCostMedia` lines (programmatic and Direct Booked Digital) take delivered spend from `FIXED_COST_REPORTED_DAILY_FACT.REPORTED_SPEND` (same Direct reader; `collectFixedCostLineIds` walks prog + digital display/video/audio/BVOD). Programmatic lines are keyed once on Overview under Direct.

Channel tabs cached 4h via `unstable_cache` tag `pacing-campaigns`. Portfolio GET reads `pacing_portfolio_snapshots` (0081 AUTHOR ONLY) for `(as_of_date, scope_key, live_only)`; admin miss/`?refresh=1` builds inline (`maxDuration` 300); non-admin miss is 202 until that scope row exists. A failed or still-running build with an earlier same-scope row returns 200 `stale` and is not stored in the Next data cache.

**Partner file ingest** `GET|POST /api/cron/partner-ingest` (`assertCronSecret`, `maxDuration` 300) pulls Channel Factory Datorama workbooks from `snowflake@assembledview.com.au` via Graph client-credentials (`Mail.ReadWrite`), writes `ASSEMBLEDVIEW.RAW.PARTNER_FILE_LINES` first, then range-replaces `PARTNER_DELIVERY_DAILY` in one `withSnowflakeSession` (BEGIN/DELETE/INSERT/COMMIT — never `querySnowflake`/`execWithRetry` for that txn). Vercel `15 23,0 * * *`, acts at 10:15 Melbourne (`MELBOURNE_CRONS`) (08:30 Sydney); the old `0 3 * * *` slot is not in `vercel.json`. Lib: `lib/partner-ingest/`. Tests: `npm run test:partner-ingest`. Partner-file money path: `RAW.PARTNER_DELIVERY_DAILY` → `MART.VW_PACING_PARTNER_FILE` (Channel Factory) / `MART.VW_PACING_PARTNER_OOH` (Vistar) → `PACING_FACT` (`TSK_REFRESH_PACING_FACT`) → `SP_REFRESH_FIXED_COST_NIGHTLY` (3-day window and partner-file / direct-digital backfill via `SP_REFRESH_FIXED_COST_REPORTED_DAILY`, then `SP_REFRESH_ASSUMED_SPEND_DAILY('changed')`) → `FIXED_COST_REPORTED_DAILY_FACT.REPORTED_SPEND`. CALL the daily proc with lowercase ids. Hand-supplied delivery: Vistar as `RAW.PARTNER_DELIVERY_DAILY` `SOURCE = 'Vistar manual'` (wins over the feed per IO to the file's last day, SD3); CM360-path partners (Quantcast) as `MART.CM360_MANUAL_ROWS`, written straight into PACING_FACT when older than the task's 14-day window (SD2). Campaign delivery Programmatic OOH reads PACING_FACT `Programmatic - OOH` via `snowflakeChannelsForDeliverySource(partner_file, …, prog_ooh)`.

→ `modules/pacing.md`

## 4. Client dashboards

**Routes** `/dashboard` (agency overview) · `/dashboard/[slug]` (client portfolio) · `/dashboard/[slug]/web` (Web & search, switch `web_search`; a client also needs a published report, else 404; admins see a notice when it is off, and a setup state when there is no report) · `/dashboard/[slug]/web/builder` (staff report builder, admin only, client role 404) · `/dashboard/[slug]/[mba_number]` (campaign delivery) · `/dashboard/[slug]/creative` · `GET /api/dashboard/[slug]/web-report` · `POST /api/dashboard/[slug]/web-builder` · `GET`/`POST /api/dashboard/[slug]/web-kpis` (Web & search KPIs and monthly targets, admin only) · `GET /api/dashboard/[slug]/media-results` (client hub Media and results, admin only) · `GET /api/dashboard/[slug]/[mba_number]/creative` (creative performance for one MBA; switch `creative_performance` on for every client, else 404 for every role; client slug or MBA mismatch is 404, same as the campaign page; a missing `V_CREATIVE_PERFORMANCE_DAILY` is 503). When the creative flag is on, the campaign page shows a Top 3 strip after Where we are and those ads inside each delivery line. Web & search is a client tab, not a campaign section. GA4 and Search Console stay off the campaign page.

Campaign delivery charts are one `DeliveryDailyChart`. Series use the chart tokens (`--av-chart-1`, `--av-chart-2`, `--av-chart-3`, `--av-ink`), never a channel colour. An empty chart says "Starts <date>" or "Awaiting first report". A new delivery container uses that chart. Creative performance and Web & search read `sql/snowflake/mart/views/creative_web_search_views.sql` (`V_CREATIVE_PERFORMANCE_DAILY`, `V_GA4_CAMPAIGN_DAILY`, `V_GA4_SOURCE_MEDIUM_DAILY`, `V_GA4_EVENTS_DAILY`, `V_GA4_PAGE_TITLE_DAILY`, `V_GA4_LANDING_DAILY`, `V_GA4_CITY_DAILY`, `V_GSC_SITE_DAILY`, `V_GSC_QUERY_DAILY`, `V_GSC_PAGE_DAILY`). `V_CREATIVE_PERFORMANCE_DAILY` and `V_CREATIVE_ASSETS` are live. Migration `0098` (`ga4` / `gsc` accounts, `creative_preview_cache`, `client_web_reports`, `client_web_report_versions`) is applied; code still checks the marker `0098_ga4_gsc_accounts_and_creative_previews`. `0102` (`creative_preview_cache` `preview_kind`, `view_url`, `source_hash`) is authored and not applied. Preview images are served only by `GET /api/creative-previews/[platform]/[creativeKey]` from private Blob, filled by the `creative-previews` cron (17:00 UTC). The campaign creative API returns that route path as `previewUrl`; the Top 3 cards, line creative rows and social ad set tables show it and open `CreativePreviewSheet`.

This is the client-facing surface. Client-role users are confined here by `middleware.ts` and must be scoped by `checkClientMbaAccess` in every handler that serves it. The admin home `/dashboard` is `HomeVersionTabs`: New home `components/dashboard/AdminHome.tsx` (Mine/All, brief, numbers, Tasks / Meetings / Activity starting lanes, spend by client, live and due-to-start campaigns) and Classic home `DashboardOverview`, as tabs during the rollout.

Spend on these pages derives from `schedule_months`, not from live platform data. Client-hub Plan committed is elapsed planned in the date window ÷ planned in the window (`computePlannedSpendTotals`) — not the window total ÷ itself.

Campaign MBA compositor is `CampaignPageAssembly`. Layout contract (section order, campaign read, `CampaignStatusStrip`, `ChannelsAtAGlance`, Connecting, null-KPI) lives in the dashboards module. Campaign reads: `GET|POST /api/campaign-reads/**` (`lib/campaign-read/`), table `campaign_reads` (0079/0082 AUTHOR ONLY; generate is 202 + `after()` job; stale `generating` >10m → `failed`).

→ `modules/dashboards-charts-exports.md`

## 5. KPI

Three-table cascade, most specific wins: `campaign_kpi` (per line item) → `client_kpi` (per client) → `publisher_kpi` (benchmark defaults by publisher + bid strategy + media type).

Fan-out from line items lives in `lib/kpi/`. `campaign_kpi.line_item_id` is the join key to both plan lines and Snowflake facts. Writes upsert on `(lower(mba_number), version_number, lower(line_item_id))` — never a second row. The media-plan KPI modal persists `campaign_kpi` immediately when the plan has an identity; plan save still syncs and always writes `cpv` null plus `target_source: "target"`. Industry benchmarks for empty published live/booked/approved lines are `scripts/kpi/backfill-benchmarks.mjs` (`target_source: "benchmark"`; fail-closed on twins). The campaign MBA KPI review is per channel-platform group (`lib/kpi/kpiReview.ts`) and never averages targets across channels. Channel KPI-band tiles use the same group resolver (`lib/kpi/kpiBandTargets.ts`) so the band and the review row show the same target and pill. Entered metrics are CTR / VTR / conversion rate / frequency; CPV on the card is a plan rate or delivery rate. Review rows name `target` vs `benchmark`. The campaign page mounts the section for admins only (`shouldShowKpiReview` is true only when `isAdmin` and there is at least one card).

→ `modules/kpi.md`

## 6. Trafficking & creative

Naming/trafficking builder generates platform names from plan lines (`lib/naming/`). The trafficking page also lists the plan's delivery that landed on no line (D5, `PlanUnmatchedDeliveryPanel`, `/api/mediaplans/mba/[mba]/unmatched-delivery`). With switch `meta_settings_check` on, it also has a read-only Meta settings check (Meta ad builder phase 0, `MetaSettingsCheckPanel`, `/api/mediaplans/mba/[mba]/meta-settings-check`, `lib/meta/*`): a live Marketing API read of the plan's Meta items, never a write. Creative assets are a Postgres row (`creative_asset`) plus a Vercel Blob file; previews, frames, live mockups and ad copy hang off `/api/creative-assets/*`.

→ `modules/trafficking-creative.md`

## 7. Publishers, specs & ingest

**Routes** `/publishers`, `/publishers/[publisherId]` · `/admin/schedule-ingest` · `/mediaplans/mba/[mba_number]/ingest/[stageId]` (staff Parse Review)

Three related-but-distinct stores, all joined on `publishers.id` and never on display name:
- `publisher_profiles` — how to parse a publisher's schedule spreadsheet (`detect_signature`, `column_map`, `field_defaults`, `money_rules`, `grid_semantics`, `line_granularity`). Config is jsonb on the row, not TypeScript per publisher.
- `publisher_value_synonyms` — learned publisher prose → AV canonical (`0060` AUTHOR ONLY). `publisher_id` NULL is a global suggestion, never auto-applied.
- `publisher_specs` + `spec_runs` — material specs and deadlines.
- `ingest_stages` → `ingest_runs` → `ingest_eval_runs` — staged review package (`IngestReviewPackage` jsonb, including `line_audit`, nested `parse_review` per-row decisions, and unconfirmed `proposed_profile`) plus `source_file` jsonb (0068 AUTHOR ONLY; private Blob `ingest/{stageId}/{filename}`; null when Blob retain failed — review still stages), then accepted run history, then weekly parser-accuracy scores (`0067` AUTHOR ONLY; overlay until applied). OOH detail lands in `line_item_panels` + `line_item_panel_flights` (no money columns; spend stays on the burst).

## 8. Clients

`clients` is 90+ columns: identity, contacts, per-channel fee percentages, per-channel ad-serving rates, legacy platform id columns, brand colour and logo, `client_brain`, `slug`, M365 identity, `client_name_aliases`. More than one account per platform lives in `client_platform_accounts` (`0096` AUTHOR ONLY). `0098` adds `ga4` and `gsc` to that check and adds `creative_preview_cache`, `client_web_reports` and `client_web_report_versions`. It is applied. The client page lists GA4 and Search Console only when `NEXT_PUBLIC_PLATFORM_ACCOUNTS_WEB` is `1`. `clients.idmeta` stays the Meta page id. The Meta ad account is `platform = meta_ads`. The edit form (`components/EditClientForm.tsx`) lists accounts and leaves the old id fields read-only under Legacy. CM360 and DV360 pick from `MART.V_PLATFORM_ADVERTISERS`.

`slug` **is** tenant identity (`lib/clients/slug.ts`); the `legalsuper → legal_super` override is load-bearing. Pacing uses a different slugifier — do not merge them casually.

The client hub's Identity section (admin only, read only) shows each system a client's name has to match: app record, Xero, ad platforms (new accounts and the old `clients.id*` fields marked "old field"), web report, MyHours, Fireflies, Microsoft 365 and finance owner. `lib/clients/identity.server.ts` `loadClientIdentity` reads them in parallel; a missing table makes that row "not ready", never a broken page. `lib/clients/identity.ts` `buildIdentityRows` turns them into rows, missing first, each linking to the screen that fixes it.

The client hub `/client/[slug]` (admin only, Q370-Q376) is one page with tabs: Overview, Campaigns, Web & search, Creative, Invoices, Work, Brain, Onboarding, Setup (`lib/clients/hubTabs.ts`; `?tab=`, Overview has none; switching is client side with `pushState`, the date range is kept). Overview is counters that filter (All, Live now, Behind with dollars at stake, Starting soon, Invoices overdue), then Campaigns (pace from Pacing's stored lines, `GET /api/pacing/lines?stored=1`, rolled up by `paceByMba` through `campaignOverviewSummary`, so it matches Pacing), then Media and results, then Web & search, Invoices and Work cards. Media and results (`components/client-hub/HubMediaResults.tsx`, `lib/clients/mediaResults.ts`) is planned media by channel from the hub's `monthlySpend` (the published plans' monthly schedule, not delivered spend, so cost per result is on plan), results against target from `GET /api/dashboard/[slug]/media-results` (admin only; the first active Web & search KPI with a target, else GA4 sessions; channel traffic from `MART.V_GA4_SOURCE_MEDIUM_DAILY` matched by source and medium), cost per result through `cpa`, and rule-written What moved. The client page `/dashboard/[slug]` passes no tab and stays one long page.

Client set-up and onboarding (CC1, Q530 and Q570 to Q579; needs SQL 0168, no switch): the hub's Start set-up saves a new client with only its name and code (`POST /api/clients/setup`) plus a `client_setups` row (status setting_up), and opens its Onboarding tab (`?tab=onboarding`, `components/client-hub/HubOnboardingTab.tsx`, `GET`/`POST /api/clients/[id]/onboarding`). The tab shows the full (30 day) or light (14 day) checklist in five phases with an owner, due date and state per item; amber at 3 business days over or waiting on the client, red at 10 (`lib/clientOnboarding/rules.ts`). Items with an auto rule tick themselves from evidence read at request time (`store.server.ts` `evidenceFor`, C-706). Ready = every R item done or not needed; Close onboarding needs every other item closed and ticks 5.3 itself. The client list shows a Setting up pill and filter. Checklists are edited on `/admin/onboarding-checklist` (`/api/admin/onboarding-templates`). Before 0168 every read is null and every write is 503. A won opportunity for a prospect starts the same set-up from its page (CC2, `POST /api/new-business/opportunities/[id]/client`, `setupFromOpportunity`): `client_setups.opportunity_id` and `opportunities.client_id` link the two both ways, and the Onboarding tab links back to the opportunity. While a set-up is open the tab has "AVA fills the details" (CC3, Q541, Q542, `components/client-hub/OnboardingDetailsCard.tsx`, `POST /api/clients/[id]/details`, `lib/clientOnboarding/details(.server).ts`): Scan reads the home page and up to 9 same-site about, contact, privacy and terms pages through Site Watch's checked `fetchUrl`; a dropped document is read in memory as the campaign brief prefill does; Check asks the government ABN Lookup JSON service (env `ABN_LOOKUP_GUID`). Each suggestion shows its source, is checked by `cleanDetail`, and nothing saves until a person presses Save these details (the client `PATCH`).

The client WIP view `/client/[slug]/wip` (admin only, switch `client_wip_view`, campaign path phase F, Q322) is read only: each current campaign of the client group with its step, status, approval waiting, pacing flags and billing this month (`clientWip` in `lib/campaignPath/live.server.ts`; see the m365 module page).

## 9. Codex (tasks, time, meetings)

`/tasks`, `/tasks/[id]`, `/tasks/projects/[id]` (project board, B39; `?view=list` the list, B40), `/admin/fireflies-unattributed`, `/admin/myhours-mapping`.

Flow: Fireflies meeting → `client_notes` (attributed to client / publisher / internal / new business) → AVA proposes → `ava_task_proposals` / `ava_time_entry_proposals` → human accepts → `tasks` / MyHours entry. Crons: `fireflies-sync` and `myhours-sync` every 6h, `codex-recurring` daily, `codex-notifications` daily at 08:30 Melbourne (B41), `auth0-roster-sync` every 6h into `team_members`.

Identity here is **email**, not a numeric user id.

Switches: `codex_roster_aliases`, `codex_notifications` (the bell, notifications, the daily reminders and email digest), `codex_routines` (the Monday client brief; marker 0133). The rest (`codex_v2` and its dependants) were retired in FS4: Tasks, search, saved views, projects, links, triage, inbox, work views, Microsoft 365, notes, decisions and threads are always on (see `INVARIANTS.md`). Staff only; outside `/tasks` Codex data is read-only and admin-only (decision 3 B); pages outside link into `/tasks` to write (C-200; named server exceptions: relabel, Fireflies, recurring, the Auth0 roster sync and login, the daily notifications cron; guard: the lint boundary in `scripts/codex-boundary.mjs`). Internal meeting summaries: staff yes (decision 52), Ava no (F9).

→ `modules/codex.md`

## 10. Scopes of work

`/scopes-of-work` list, create, view, edit. One table (`scope_of_work`) with jsonb `cost` and `billing_schedule`; PDF via `lib/generateScopeOfWork.ts`.

## 11. Planning & insights

`/tools/behavioural-planner` is the Behavioural Change Sequence planner with deterministic narration — not the chat widget. `lib/planning/` is the largest lib directory by bytes (30 MB, mostly reference data). Uploaded Roy Morgan workbooks parse through `lib/planning/upload/` into the same `AudienceResponse` as the live Snowflake path, persist via `planning_audience_uploads` / `planning_uploaded_audiences` (0058 AUTHOR ONLY), and enter the five stages as `AudienceDraft.source = "uploaded"` (`POST /api/planning/audience/uploaded`). Stage B upload UI is `UploadAudienceDialog` + `UploadedAudiencePicker` (file POST, never client-side parse). Saved planner audiences live in `planning_audiences` (`definition_json` is additive: `source`, `uploaded_audience_id`, `upload_file_name`, `upload_wave_code`, `upload_filter_label`; missing `source` loads as composed). `campaign_insights` is append-and-supersede, never delete.

## 12. Knowledge hub

Client-accessible learning centre. Content is file-driven from `src/data/learning/*` — no database. Sections, guides, platform playbooks, calculators, resources, UTM builder.

## 13. AVA

**Entry** `POST /api/chat-v2`. Widget mounted for admins only via `AdminAssistantGate`; the API 403s non-admins.

- `lib/ava/modelConfig.ts` — Claude profiles (`chat` medium / `report` high). Opus 5.5. Report calls stream. `ANTHROPIC_MODEL` is ignored.
- `lib/ava/agentLoop.ts` — the tool loop. Replays thinking blocks. Switches to `report` after a report skill is loaded in the turn.
- `lib/ava/tools/registry.ts` — the tool surface (~34 tools: `getCampaignContext`, `queryCampaignLines`, `queryScheduleMonths`, `queryFinanceSummary`, `getPacingSnapshot`, `runScenario`, `applyFormPatch`, `adjustLineItems`, `calculateMediaMath`, `loadIngestIntoForm`, `acceptIngestProposal`, `saveClientBrain`, `generatePerformanceReport`, `getBrandAssets`, …). Offer of `accept_ingest_proposal` is surface-aware (`avaToolDefinitionsForPage`); `run_scenario` is offered only on `/pacing/*` and `/dashboard/*`. `get_brand_assets` is admin-only.
- `lib/ava/applyIngestLineItemsLoad.ts` — create/edit `handleSetLineItems`: enable channel flag if off, dual-write hydration on edit, scroll to the section. On edit, Partial MBA unions loaded billing-stable ids into the channel selected set (all-in).
- `lib/ava/skills/registry.ts` — skill guidance loaded on demand. `assembled-insight-commentary` is 1.2.0, `assembled-presentations` is 1.3.0, `assembled-campaign-read` is 1.4.0, and `assembled-brand` is 1.0.0-av. Commentary, the campaign read, and the performance review write Insight, Action and Outcome. `assembled-brand` pairs `get_brand_assets` (committed catalogue, no runtime zip). `assembled-campaign-read` writes the dashboard six-beat read via `POST /api/campaign-reads/generate` (202 + `after()` job + campaign-scoped tools). `generate_performance_report` builds the campaign report on the 05b v5 template. `assembled-scenario-planner` pairs `run_scenario` + `get_campaign_context` + `get_delivery_snapshot` and chains the marketing brain.
- `src/ava/systemPrompt.ts` + `voiceSpec.ts` + `docs/brain/AVA-VOICE.md` — voice
- `db/avaClient.ts` + `AVA_DATABASE_URL` — a **separate connection as role `ava_readonly`**, fail-closed with an explicit per-table `GRANT SELECT` allowlist. Adding a table to AVA is a migration, not a code change.
- Pages publish `PageContext` to `window.__AV_ASSISTANT__` via `lib/assistantBridge.ts`.

→ `modules/ava.md`

## 14. Admin & M365

`/admin/users`, `/admin/users/new` (Auth0 Management API), `/admin/media-container-best-practice`, `/admin/m365-reconciliation`, `/admin/schedule-ingest`, `/admin/myhours-mapping`, `/admin/fireflies-unattributed`, `/admin/reports`, `/admin/features` (feature switches, 0111; `GET`/`POST /api/admin/features`), `/admin/web-reports` ("Web reports" in the Admin nav group, was "Analytics" in Deliver until Q373; list and edit of client Web & search reports; every client is listed; search; the edit page reuses the dashboard builder and picks GA4 / Search Console), `/pacing/(shell)/data-issues`, `/data-quality/relabel` (Relabels, Q454), `/pacing/(shell)/admin/relabels` and `/pacing/(shell)/admin/unmapped-placements` (redirects).

M365 provisioning (SharePoint sites, Teams groups) is flag-off by default and logs every attempt to `m365_provisioning_log`. Microsoft 365 links (phase 0, read only in Microsoft 365): `/admin/m365-reconciliation` scans and links clients and campaigns to their Teams, channels and folders (`POST /api/admin/m365-links/scan`, `GET`/`POST /api/admin/m365-links`, table `m365_links`); the client hub and the campaign edit page show Open in SharePoint and Open in Teams when linked. Anchor client per `mbaidentifier` group is enforced by a partial unique index.

→ `modules/m365.md` · `modules/admin-misc.md`

## 15. Roz (Site Watch)

Daily scan of each client website, behind switch `site_watch` (needs migration 0122). `GET /api/cron/site-watch-enqueue` (06:00 Melbourne, `lib/cron/melbourneCrons.ts`) adds a site per new `clients.website`, queues one run per enabled site (nothing is deleted). `GET /api/cron/site-watch-worker` (every 5 minutes, 19:00 to 22:55 UTC) claims runs with SKIP LOCKED and scans by plain HTTP for up to 240 s, resuming next call. A run with Critical changes emails `getOpsEmailRecipients()` once, in Roz's voice. `/site-watch` (sidebar Work > Roz, admin only, read only) has tabs To review, Seen and What Roz tracks: one table of grouped changes in plain words (`describe.ts`), collapsed by client, filtered by kind of change, with a 14-day strip per site, 14, 30 or 90 days or all, Mark seen with Undo and keyboard (`/api/site-watch/changes/seen`, `/unseen`), and what Roz checks plus every site with a Tracked switch, Edit (key pages, page limit, copy and look) and Add a site (`/api/site-watch/sites`), through `lib/siteWatch/store.ts`; with the switch off it says so instead of a 404. No Ava tool or Teams reporter yet (phases 3 and 4); GTM container inspection is phase 2.

→ `modules/site-watch.md`

## 16. Data quality queue

One queue of data problems, each with the plan, the line, the rule and a fix link, assigned to the plan owner (S17), behind switch `data_quality_queue` (needs migration 0123). Every check writes through `recordFindings` (`lib/dataQuality/items.server.ts`). The daily relabel-drift cron runs the sweep: publish validation refusals on published versions (test clients skipped), relabel drift, and unmatched delivery from the Relabels > Unmapped queue read (S5b; UX2 D4 A: whatever `unmatched_delivery_queue` says, so Data quality is the one inbox). `/data-quality` is admin only and opens Sources (incoming delivery by source, Q453: synced, rows, matched, live lines; each unmatched name links to its plan line in place, picked by client, plan and line from `GET /api/data-quality/plan-lines`; search groups show the Google Ads account name; Google Ads, Meta, CM360 and DV360 panels download a rename sheet, `GET /api/data-quality/rename-sheet`). The plan problems list (`/data-quality/queue`) and its digest section, home card, owner emails and Ava tool sit behind `data_quality_plan_list`, off by default (Luke Q521, 15 Dec); relabel has no tab.

→ `modules/data-quality.md`

## 17. Wall screen

The office TV loop of live and upcoming campaigns, clients, publishers, pacing health, the week's biggest ROAS lifts, ads in market, optimisations from the Google Ads and Meta change logs, industry lead stories and a new business holding slide, behind switch `wall_screen` (needs migration 0135). Client names show; dollar amounts never do (D1, `assertNoMoney`). `GET /api/cron/screen-snapshot` (every 15 minutes, acts 06:00 to 19:59 Melbourne) stores one aggregate in `screen_snapshots`. `/screen/[link]`, `GET /api/screen/[link]/feed` and `GET /api/screen/[link]/creative/[n]` pass middleware with no session: the signed device link (`SigningPurpose` `wall-screen`, row in `screen_links`, revocable) is the authorisation, checked in the page and the route. Links are made and revoked on `/admin/screen-links`.

→ `modules/wall-screen.md`

## 18. New business

Pitches and prospects (NB1, Luke Q360-369; one page since Q383), behind switch `new_business` (needs migration 0162), admins only. Sidebar group "New business" above Plan with one link, `/new-business`: totals across the top, the board by Lead, RFP, Pitch (table with CSV; Won and Lost behind filters; a Teams marker on each card), and a "Needs you" panel (next steps due this week, New Business channels not in AV with Link). `/new-business/opportunities` redirects there; each opportunity has `/new-business/opportunities/[id]` (Teams card first). Stages are Lead, RFP, Pitch, Won, Lost; no score. `value_cents` is expected total billing, ex GST. `lib/newBusiness/store.server.ts` is the only reader and writer of `opportunities` and `opportunity_stage_events` (every stage move); client set-up reads and links through its `opportunityLink`, `getOpportunity` and `linkOpportunityClient`. Creating an opportunity makes its channel in the New Business Team (`/sites/NewBusiness`) and six pitch folders (`lib/newBusiness/teams.ts`, same rules as campaign provisioning: pending row before the channel, a first-run name clash stops, retry adopts its own; when the typed name matches a free channel the form links it instead, Q385); NDA = private channel, no folders (C-650). With Codex projects on it also makes a `pitch` project with five tasks (`lib/newBusiness/codex.server.ts`, a named C-200 writer). Linking a channel that is already there (NB4) uses the shared `components/m365/LinkPicker.tsx`, both ways: from a channel in "Needs you" (pick an opportunity with no channel, or make one from the channel) and from an opportunity (pick a free channel; best match by name); both POST `/api/new-business/opportunities/[id]/teams` `{ what: "link", channelId }` (`linkChannel`). The opportunity page lists its folder's files and one level into each subfolder (`listChannelFiles`, read only, Sites.Selected on `/sites/NewBusiness`). Owner names come from the Codex roster (`listStaff`); the owner field picks from it. A Won opportunity shows a Client card (CC2): with no client yet it offers Start client set-up (name and owner filled in), which saves the client as Setting up and sets the opportunity's client; after that the card links to the client's Onboarding tab (`setupForOpportunity`).

## 19. Fixes and features

What Patch is fixing and what features are coming, for staff (Luke Q595-609), admins only, no switch. A Claude run (scheduled task, about 9:15am and 5:15pm Sydney weekdays) reads the Patch tracker and the coordinator's features list and POSTs `{ items }` to `/api/cron/work-status` with header `x-work-status-key` (`SigningPurpose` `work-status`; the key is shown to admins by `GET /api/admin/work-status/key`). That door only writes `work_status_items` and `work_status_runs` (`lib/workStatus/store.server.ts`); a missing item is kept. Six steps (`STEP_LABELS`, 0 Heard to 5 Live), flags waiting on and on hold. Admins hide or reword one item (`PATCH /api/admin/work-status/[key]`); a step change clears that. An item that moves to Live gets `live_on`, a bell notice (`work_live`, target `work_status`, `lib/codex/workLiveNotify.ts`, never in the digest) to whoever raised it, and a What's new note in Help (`GET /api/admin/work-status?view=help`). Live items stay 30 days, then sit under Done.

## Public pages

`/screen/[link]` (wall screen, section 17) also passes middleware with no session, on its signed device link; it is not a public page. `/privacy` and `/data-deletion` are public pages (`app/privacy/page.tsx`, `app/data-deletion/page.tsx`). They render per request like every page, so their scripts carry the CSP nonce (`SECURITY-HEADERS.md`). Middleware lists both in `PUBLIC_PATHS`, so a missing session does not redirect to `/auth/login`, and a session does not redirect away. `ClientLayout` treats both like `/`: no sidebar and no app chrome, logged out or logged in. Changeable facts live in `lib/legal/privacyConfig.ts`. The logged-out homepage (`app/page.tsx`) links to `/privacy`. `/privacy` links to `/data-deletion`. Logged-in `/` still redirects to `/dashboard`.

---

## Cross-cutting choke points

Touch these and you are touching everything. Check `BLAST-RADIUS.md` first, every time.

| File | Why |
|---|---|
| `lib/utils.ts` | 216 importers. `cn()`, theme, `mediaTypeTheme` (channel colour keys are load-bearing) |
| `lib/rbac.ts` | 53 importers, edge-safe, fail-closed role resolution |
| `lib/mediaplan/burstAmounts.ts` | The only place fee/media split is computed |
| `lib/mediaplan/serializeBurstsJson.ts` + `formatBurstsForPersist.ts` | The `bursts` shape contract |
| `lib/mediaplan/lineItemIds.ts` | The `line_item_id` format contract |
| `lib/data/toApiRow.ts` | Drizzle → API shaping; `IDENTIFIER_TEXT_FIELDS` must never be coerced to numbers |
| `lib/data/planShapes.ts` | Consolidated row → legacy per-channel shape |
| `lib/api.ts` (3,799 lines) | Isomorphic client/server API monolith; imported by client components, so no Node-only deps |
| `lib/nav/routeManifest.ts` | Single source of truth for sidebar, breadcrumbs, command palette |
| `lib/format/money.ts` / `lib/format/date.ts` | en-AU AUD; rounding changes cause reconciliation drift everywhere |
| `lib/brand/tokens.json`, `lib/brand/index.ts` | Single source for brand colour, type and radius. `readableTextOn` picks ink or white. CSS variables in `app/globals.css` and `styles/chart-tokens.css` match it (`npm run test:brand`) |
| `components/brand/EntityMark.tsx` | Only paint for a client or publisher colour (`ClientMark`, `PublisherMark`) |
| `components/brand/HeroBand.tsx`, `ArchTrio.tsx`, `JourneyLine.tsx`, `IAOCards.tsx` | Campaign hero chrome, shown on `/design-system` and not mounted on live pages. Journey steps follow `CAMPAIGN_PHASE`; Cancelled is a pill. IAO cards render only a filled insight, action or outcome. |
| `components/brand/BrandLoading.tsx`, `public/brand/` | Dot-mark loading state. Logos, sign-in arches, and `icon-512.png` live in `public/brand/`. App icons are `app/icon.svg` and `app/apple-icon.png` |
| `lib/pdf/brandPdf.ts` | Plus Jakarta Sans and `PDF_COLOURS` for MBA, billing schedule and scope PDFs. Excel and email read `lib/brand` (`BRAND.font.excel`, `EMAIL_FONT_STACK`) |
| `middleware.ts` | Authentication only. Never assume it did a tenant check. Also the View as client read-only gate (`decideViewAsGate`) |
| `lib/auth0.ts` / `lib/auth/viewAs.ts` / `lib/auth/viewAsAuth0.ts` | `auth0` wraps `auth0Raw` so `getSession` can return a View as client user. Every role decision passes through it |

## Shared layout

`components/layout/PageHeader.tsx` is the page title. `Section.tsx` is the section title. `PageShell.tsx` sets page width (`full` 1920px, `standard` 1600px, `reading` `max-w-3xl`, `narrow` `max-w-xl`). `navChip.ts` (`navChipClass`) is the nav pill. `components/ui/data-table.tsx` is the sortable table with CSV export; `Table` primitives stay for layout-only tables. Visual reference: `/design-system` (`app/(internal)/design-system/page.tsx`), including the Charts section (`ChartSamples.tsx`, `chart-samples.ts`). Chart colours: `lib/chart-theme.ts`. `ClientBrandProvider` and `lib/client-dashboard/theme.ts` are removed. Client colour paints only `EntityMark`. Status colour is `lib/design/status.ts` (tone classes and `StatusPill` in `components/ui/status-pill.tsx`). Direct `bg-pacing-*` / `text-status-*` strings are remaining UI-3 debt. Media type colour is `lib/design/mediaFamilies.ts`. `app/(internal)/layout.tsx` returns `notFound()` in production. No sidebar entry.

## Scale reference

71 pages · 197 API route handlers · ~450 component files · ~1,440 lib files · 78 live Supabase tables · 50 applied migrations · 18 crons · 20 media channels.
