# AssembledView — rules for AI-assisted changes

A media agency operating platform for Assembled Media: media plans (MBAs), delivery pacing, finance and billing, client dashboards, KPIs, trafficking and creative, and an embedded assistant (AVA).

The app is deeply interconnected and uncoordinated changes cause regressions in distant domains. The architecture brain at **`docs/brain/`** exists to prevent that. These rules are mandatory for every session.

## What the system is

- **Data:** Supabase Postgres (Sydney) via Drizzle — `db/`. RLS on every table. **This is the system of record.** Xano is out of the runtime path.
- **Warehouse:** Snowflake `ASSEMBLEDVIEW.MART.*`, read-only, delivery and pacing facts.
- **App:** Next.js 15 App Router.
- **Auth:** Auth0 v4. `middleware.ts` authenticates; **every route does its own authorisation and tenant check.**
- **Hosting:** Vercel (`avmediaplan`), crons in `vercel.json`. Files in Vercel Blob.
- **AI:** Anthropic SDK. AVA reads through a fail-closed `ava_readonly` role with a per-table grant allowlist.

## Before you change anything

1. `docs/brain/MAP.md` — find the section, note its routes, lib, API prefix and tables. Start here every time.
2. `docs/brain/modules/<section>.md` — the detail page for that area.
3. `docs/brain/BLAST-RADIUS.md` — search **every file you plan to modify**. The listed consumers are your test checklist.
4. `docs/brain/KNOWN-ISSUES.md` — the bug may be recorded already, with constraints on the fix.
5. `docs/brain/INVARIANTS.md` — one line per rule; the full rule is under its id in the module page's Invariant detail. Never violate. If the task requires it, stop and flag it to Luke. That is a decision, not an implementation detail.
6. `docs/brain/AI-DIRECTIONS.md` — context budgets, task-to-file routing, prompt-pack shape.

## After you change anything

7. **Update the brain in the same commit** if the change altered anything it describes: a contract, a dependency edge, a data shape, a gotcha introduced or resolved. Surgical edits — these are reference pages, not changelogs.
8. New decision → one present-tense line in `INVARIANTS.md` with the next free `I-` id, and its full text under that id in the module page's Invariant detail (no dates, no branch names). New debt → `KNOWN-ISSUES.md` with the next free ID. Fixed a known issue → mark `FIXED (commit)` and move the row unchanged to `KNOWN-ISSUES-ARCHIVE.md`; never delete a row.
9. New table or column → row in `DATA-MODEL.md` and `db/README.md` alongside the SQL.

## Hard rules (violations cause production incidents)

- **Fee math** goes through `lib/mediaplan/burstAmounts.ts` only. Never a local media/fee split. Fee is a slice of gross, never `net × fee%`.
- **`bursts` shape** (`serializeBurstsJson.ts` / `formatBurstsForPersist.ts`) and **`line_item_id`** (`lineItemIds.ts`) are cross-domain contracts — pacing, billing, finance, Snowflake, dashboards and exports all parse them. Change every consumer or none.
- **Published version = `media_plan_masters.published_version_id`** and `media_plan_versions.published_at`. Never `max(version_number)`, never inferred from `campaign_status`.
- **`approved_slice` is frozen at publish.** Never mutate it afterwards.
- **Direct digital estimated spend** comes only from `estimateDirectDigitalSpend`; ad-serving and overview rows hold delivery counts, never spend. Full rule in the pacing module's Invariant detail (search the function name) before touching pacing spend.
- **`NaN`** from deliverable math is a "no recompute" sentinel, not a zero.
- The **`PacingStatus` ladder order** mirrors a Snowflake view — do not reorder.
- **The twin pages:** plan form behaviour shared by `app/mediaplans/create/page.tsx` and `app/mediaplans/mba/[mba_number]/edit/page.tsx` lives once in `app/mediaplans/_form/`; change it there. Code still in one page needs the same change in the other: move it to `_form` first.
- **New API routes implement their own tenant checks.** Middleware only authenticates. Only `admin` is unscoped.
- **Money in the plan core is integer cents.** Convert at the edge.
- **Adding a media channel** means completing ALL ~12 registry maps listed in `BLAST-RADIUS.md`, or the channel half-works.
- **Migrations are authored, never applied, by AI.** Write the SQL into `db/migrations/`, hand it over, then hand-sync `db/schema/*.ts` (whole index: column order, direction and partial `WHERE`). `npm run db:generate` must be an empty diff, but the real gate is `npm run db:drift` against the applied database. Backfills need a `migration_markers` guard.
- **Names containing `xano` are frozen contracts** (`MART.XANO_LINE_ITEMS_SNAPSHOT`, `/api/cron/xano-line-item-sync`). Do not rename them.

## Working rules on this project

- **No AI edits Luke's repo directly.** Build in your own clone or branch; changes ship as `.mbox` packs that Luke applies himself with `git am`. One commit = one gate review.
- **Use the project skills (`.claude/skills/`).** `ponytail` on every coding task: smallest change that fully solves it; never cut validation, data-loss guards, security or accessibility. `vercel-react-best-practices` when writing or reviewing React/Next.js code. `vercel-composition-patterns` when building or reshaping components. `web-design-guidelines` when reviewing a screen for accessibility and UX.
- **State confidence.** Every diagnosis and recommendation carries a confidence percentage. Under 90%, ask, saying what would raise it. Never guess a schema, a route or a business rule: read the file, or verify table and column names by schema inspection.
- **Discovery before build.** New features start with a read-only discovery file in `docs/superpowers/` (plan, options, confidence). No build until Luke approves it.
- **Decision gates are explicit.** Questions for Luke are numbered, in plain words, each with a recommendation. While waiting, keep building on the recommended option, except for money or anything that cannot be undone: those wait for Luke's answer.
- **Phase reviews.** At the end of each phase an independent reviewer checks goals against outcomes, and the full review goes to Luke before the next phase starts.
- **Tests.** While working, run only the small, specific tests for what you touched (`node scripts/run-tests.mjs <folder>`), plus `npm run typecheck` and `npm run lint`. Before handing over any pack, `npm run gate:main` must exit 0: it runs every CI check (typecheck, lint, the ratchets, knip, the full `npm test`, the build). Judge the exit code, not the summary line. In a cloud box run it with `TZ=UTC` and no `DATABASE_URL`, plus the CI build's dummy `AUTH0_*` and `APP_BASE_URL`. `npm test` finds test files by name (`scripts/run-tests.mjs`); a new test file needs no list entry.
- **Commits.** One logical change per commit, Conventional Commits. `git add` by explicit file path only, never `git add .`. `npm run typecheck` exits with zero errors on every commit.
- **Commands for Luke are PowerShell**, one command per line: no `&&`, no `grep`, no `jq`, `git --no-pager`. Use real full paths, never a placeholder. Packs land in `C:\Projects\avmediaplan\Claude%20outputs\` (folder literally named with `%20`; quote the path).
- **Writing for Luke:** Australian English, short sentences, dot points, no em dashes.
- **No browser smoke by AI.** Luke smokes UI by hand. No commit command for UI work until he confirms the smoke.
- **Feature switches** live on the Admin Features page (`lib/features/registry.ts`), never in env vars. New behaviour goes behind a switch, off by default; a fix to a wrong result has no switch. Retire a switch 14 days after it is on.
- **Machine-to-machine calls** reuse the shared signing secret (`APP_SIGNING_SECRET` with a new `SigningPurpose`, `lib/security/signingSecret.ts`). Env vars are for real secrets only.
- **UI** uses the shared design source (`/design-system`, `components/layout/*`, `lib/design/*`, tokens only). No one-off styles. Detail in `.claude/rules/ui-design-system.md`, which loads for UI files.
- **Branching:** on Luke's PC, `localhost` is the working trunk; `main` is cherry-pick-only and auto-deploys. No direct commits to main, no force-push. Full law in `/BRANCHING.md`. On this project, **redeploy is the promote**.
- **Documentation placement:** durable knowledge → `docs/brain/`; human-facing explanation → `docs/handbook/`; time-bound plans and specs → `docs/superpowers/` with an explicit `Status:`. **Nothing new in the repo root.**
