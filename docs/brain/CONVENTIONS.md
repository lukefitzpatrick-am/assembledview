# CONVENTIONS — how code is written here

Patterns that already hold across the repo. Follow them; do not introduce a second way of doing the same thing.

## Stack

Next.js 15.5 App Router · React 18.3 · TypeScript 5 (`strict: false`, `strictNullChecks: true`) · Tailwind 3.4 + shadcn/Radix · Zustand 5 · react-hook-form 7 + zod 4 · Recharts 2 · Drizzle 0.45 over `postgres` 3.4 · Auth0 4.11 · Anthropic SDK · snowflake-sdk 3.5 · exceljs, jsPDF 4, pptx-automizer · Vercel Blob · vitest 4 + `tsx --test`.

New UI work takes colour, type and radius from `lib/brand` and the theme token classes (`bg-primary`, `text-foreground`, `bg-am-ink`), not a raw hex or an arbitrary hex class.

## Status tones

Status colour comes from `lib/design/status.ts`. One tone, one job:

- **outcome** — a finished good result (live, paid, done).
- **insight** — information that is not a problem (ahead, approved, to do).
- **action** — the working state (on track, booked, in progress).
- **attention** — needs a look (behind, waiting, differs).
- **critical** — a real problem (overdue, disputed).
- **neutral** — no signal yet (planned, no data, backlog).
- **ink** — a closed record (completed, issued).

Buttons are pills. `default` is the lime primary action, `secondary` is the forest outline, `outline` is the neutral button, `ghost` is for icon and inline actions. Cards are filled and bordered, never shadowed.

## Page titles and nav pills

Every route renders `PageShell` and `PageHeader` (or a hero built on `PageHeroTitleBlock`) and `Section` for headed blocks. Pacing and finance keep their own shells and render `PageHeader` inside them. Titles get a full stop through `punctuate` (default true). Entity names pass `punctuate={false}`. Nav pills use `navChipClass`. Pacing section tabs use `segmentChipClass`. The portfolio status definitions sit in the pacing lede (`How we calculate`, `portfolioLegendItems`); the portfolio board does not render a legend card. The design-system page (`/design-system`) is the visual reference.

## Tables

New and migrated tables use `DataTable` (`components/ui/data-table.tsx`). `Table` primitives stay for layout-only tables (forms, key-value grids). Bespoke table components are debt to move onto `DataTable`.

## Asking a question, showing a window

- Ask with `useConfirm()` (`hooks/use-confirm.tsx`), never the browser's `confirm()`, `alert()` or `prompt()`. Render `{confirmDialog}` once in the component.
  - A question: `if (!(await confirm({ title, description, confirmLabel, tone }))) return`. Name the action in `confirmLabel` ("Delete", "Save anyway"). Deletes and anything that cannot be undone take `tone: "destructive"`.
  - A message that must be read before the flow goes on (what `alert()` did): `await notice({ title, description })`.
  - Nothing after the `await` runs before the answer. Cancel, Escape, a second question and unmounting answer no. Focus starts on Cancel (on OK for a notice).
- A window is `Dialog`, `AlertDialog` or `Sheet` from `components/ui`, never a hand-built `fixed inset-0` panel. They give the focus trap, Escape, the stacking layer and a labelled title (`DialogTitle`), and they return focus to the control that opened them. Pass `aria-describedby={undefined}` when there is no description.
- ESLint refuses `confirm`, `alert` and `prompt` as globals and on `window` or `globalThis` in `app`, `components`, `hooks`, `contexts` and `lib` (tests excepted; self-test `scripts/__tests__/eslint-browser-boxes.test.mjs`).

## Showing a form error, announcing

- A field error shows under its field, never in a toast. react-hook-form forms use `FormField` / `FormControl` / `FormMessage` (`components/ui/form.tsx`): the control gets `aria-invalid` and `aria-describedby` pointing at the message.
- Submit with `form.handleSubmit(onSubmit, announceInvalid(labels))`. A failed submit announces one summary ("Fix 2 fields: Label: message; ...") and react-hook-form focuses the first invalid field. Pass the control's `ref` (spread `{...field}`) so it can take focus. Write the schema's keys in page order: the summary reads errors in schema order and react-hook-form focuses in registration (page) order; each form's test pins that focus is on the field the summary names first.
- A server refusal that names fields (a 409 or 422 with `fieldErrors`): `if (showServerFieldErrors(form, fieldErrors, labels)) return`. Same: each under its field, focus on the first, one summary. Any other failure is an action result and toasts. A form that saves under a saving window passes `onCloseAutoFocus={focusServerErrorOnClose(form)}` to it: the window's focus trap refuses the field while it is open, so focus moves once it has closed.
- A small form without react-hook-form uses `useFieldErrors(labels)` (`hooks/use-field-errors.tsx`): `if (!errors.check(found)) return`, spread `errors.control(key)` on the control (it takes the id, so the label's `htmlFor` uses it), render `errors.message(key)` under it, `errors.clear(key)` on change. Same result: message on the field, focus on the first in `labels` order, one summary. `Combobox` takes `aria-invalid` and `aria-describedby` for this.
- A form whose invalid field can be hidden or far down also renders `<FormErrorSummary labels={labels} />` by its Save button: the same text, shown after a failed submit, not a live region.
- Words for screen readers go through `announce(text, "polite" | "assertive")` (`components/ui/announcer.tsx`), never a new `aria-live` region. Assertive is for an error the user must act on.
- Toasts are for the result of an action (saved, sent, failed to save). A toast announces itself; do not also `announce()` it.
- No lint rule enforces "no toast for a field error" (a form-file `no-restricted-syntax` selector would be a sixth layer over the hex, C-200 and prerender blocks). A reviewer checks any `toast(` in a submit handler that runs before the request.

## Directory law

| Put it in | When |
|---|---|
| `lib/<domain>/` | Any business rule, calculation, mapping or contract. **All of them.** |
| `app/api/**/route.ts` | HTTP shape, auth, tenant check, error mapping. Thin |
| `app/**/page.tsx` | Route composition and data fetching. Not calculations |
| `components/<domain>/` | Presentation and local interaction state |
| `db/schema/*.ts` | Drizzle mirror of an applied SQL migration |
| `db/migrations/00NN_*.sql` | The actual schema change (applied by hand) |
| `docs/brain/` | Durable architectural knowledge |
| `docs/superpowers/{plans,specs}/` | Time-bound work with an explicit `Status:` |
| repo root | Nothing new. Ever |

A calculation that appears in a component is a defect even when the numbers are right — the next surface that needs it will re-derive it slightly differently, and that is how the fee bugs happened.

## Data access

- Import `db` from `@/db`. It is a lazy proxy — importing it does not open a connection.
- Reads and writes go through a `lib/data/read*.ts` / `write*.ts` helper where one exists. Do not scatter Drizzle queries through route handlers.
- Shape rows for API responses with `lib/data/toApiRow.ts` (camelCase → snake_case, numeric strings → numbers). `IDENTIFIER_TEXT_FIELDS` (`mba_number`, `po_number`, `abn`, `postcode`, `invoice_number`, `invoice_key`, `client_contact`, `mbaidentifier`, `line_item_id`, `mp_plannumber`) must **never** be coerced to numbers.
- Money in the plan core is integer cents in `*_cents` columns. Convert at the edge, never mid-calculation.
- Some tables are reached with `sql` tagged templates rather than the query builder — finance periods and runs, notifications, Xero matching, working drafts. Match the existing mapper style in `lib/finance/periods/postgresStore.ts` rather than inventing a new one.
- **Mirror the whole index, not just its columns.** When a migration creates an index, the Drizzle mirror must carry the column *order and direction* and the *partial `WHERE` predicate* too. Dropping either has happened across seven migrations and it is what `db:drift` exists to catch. A partial UNIQUE index is an integrity rule; a mirror that loses its `WHERE` has lost the rule.
- `db/index.ts` is `server-only`. Never let it reach an Edge or client bundle. `postgres` is in `serverExternalPackages`; `instrumentation.ts` must not import anything that pulls in `db/`. `await import("@/db")` defers loading, not bundling — Webpack still pulls the module into the client compilation. Gate: `npm run check:client-server-only` (static and dynamic imports from every `"use client"` seed; `import type` skipped; `webpackIgnore` only for the isomorphic `lib/api.ts` allowlist). Ingest DB writers live in a `*.server.ts` sibling beside client-safe helpers (`avaColumnMapping.server.ts` / `lineAudit.server.ts` pattern): `persistColumnRemap.server.ts`, `valueSynonymRepo.server.ts`, `loadPublisherProfiles.server.ts`, `ingestStageStore.server.ts`. `@/db/schema` is not server-only (pure table definitions); modules that only need types or table shapes may import it statically.

## API routes

Every handler does its own work. Assume nothing was done for you.

1. **Authenticate** — `middleware.ts` guarantees a session on `/api/*` (401 JSON otherwise) and nothing else.
2. **Authorise** — `requireAdmin`, `requireFinanceAdmin` (all finance routes), or `requireRole([...])`.
3. **Scope to tenant** — `checkClientMbaAccess` / `resolveClientMbaScope` on anything a client-role user can reach. Only `admin` is unscoped. A non-admin with an empty `mba_numbers` set gets 403, never everything.
4. **Validate** with zod at the boundary.
5. **Fail loudly.** A read failure becomes an error the UI can render (`lib/data/readResult.ts` → `lib/ui/viewState.ts`), never a silent `[]`.

Postgres errors are read through `lib/db/pgError`: `sqlStateOf`, `isUniqueViolation` (optionally for one constraint), `isMissingColumn` (42703), `isMissingRelation` (42P01), `isLockConflict` (40P01, 55P03). A failed save or load answers through `apiErrorResponse` (`lib/http/apiErrorResponse.server.ts`), never a database error's own text. See "Error messages" below.

Since B49 a 42P10 ("no unique or exclusion constraint matching the ON CONFLICT") is a plain 500, not a duplicate: `isUniqueViolation` reads only 23505, or a "duplicate key" or "unique constraint" message with no SQLSTATE. Before, any message with "unique" counted. A 42P10 means the statement names a constraint the table lacks, a code or migration fault, not a user's duplicate (B49 review R9).

Crons bypass middleware entirely — `/api/cron/*` is protected only by `assertCronSecret`. Check it first in every cron handler.

**Naming trap:** `/api/media_plans` (underscore) is the per-channel line-item surface; `/api/mediaplans` (no underscore) is masters, versions and MBA detail. They are different things.

## Error messages

What a person sees when something fails (Q858-869).

- **Server:** `catch (error) { return apiErrorResponse(request, error, { action: "Save client", labels, fieldNames, user }) }`. It logs one line with a Ref (no typed values, no row), stores the row for Admin > Errors, and answers `{ error, message, code, ref, fieldErrors?, detail? }` (`message` = the words plus the Ref, for screens that read it). With no `user` it reads the session itself; under view-as that is the viewed person. `labels` (column to form label) lets it name the field; `fieldNames` maps a column to the form's field key so the message shows under the field. `saved: "unknown"` when part of the work may have landed; `"read"` for a load. `appErrorText: true` only where the route's own thrown messages are written for people. `detail` (code, field, Ref, no data) goes to admins only, for Copy details.
- **Screen:** `const failure = await readApiError(res, fallback)`; `showServerFieldErrors(form, failure.fieldErrors, labels)` first; otherwise `failureText(failure)` in the notice or `apiFailureToast(title, failure)`. A network failure says the app couldn't reach the server and nothing was saved.
- **Words:** four parts: what didn't happen ("Couldn't save Humanforce"), why with the field's label, what to do, whether anything saved, then "Ref 7F3KQ2". Never "Failed to ...", "Unknown error", a status number on its own, SQL, a stack or a typed value. `npm run check:vague-errors` (baseline `scripts/vague-errors-baseline.json`) only goes down.
- **Forms check as people type** (`mode: "onChange"`; `onTouched` clears server field errors under the saving window).

## Formatting and locale

- Money display: `lib/format/money.ts` — en-AU, AUD, null/NaN renders `—`. Rounding changes cause reconciliation drift across finance, pacing and exports.
- Money maths lives in lib/money: `toCents`/`fromCents`, `parseMoney`, `round2` (two places for any figure, non-finite passes through), `percentOf`, `wholePercent`. check:money-inline ratchets the rest down: its per-file baseline only goes down (`--update` lowers it and never raises a count or adds a file; `--reseed` is only for the commit that changes the pattern list). It counts local money helpers by name (`parseCurrency`, `roundMoney`, `parseScheduleMoney` and the rest in the script header), `parseFloat(…replace(/[^0-9.…` parsers, percent guessing (`<= 1 ? x * 100`) and `(100 - fee)` splits.
- Dates display: `lib/format/date.ts` — en-AU only.
- Calendar dates go through `lib/dates` only. Strings in and out (`YYYY-MM-DD`, `YYYY-MM`). The business zone is Melbourne (`BUSINESS_TZ`); Sydney shares its offset at every instant, so a "Sydney" date is the Melbourne one.
  - `lib/dates/melbourne`: `getMelbourneTodayISO`, `getMelbourneMonthISO` (the "current month" everywhere, never the UTC or host month), `getMelbourneYesterdayISO`, `toMelbourneDateString` (the day of an instant), `melbourneParts` (year, month, day, hour, minute, weekday), `melbourneInstant` (a wall time as an instant), `BUSINESS_TZ` for display formatters.
  - `lib/dates/civil`: `addDaysISO`, `addMonthsISO`, `daysBetweenISO`; `isCivilDateISO` to check a real `YYYY-MM-DD` day, `weekdayISO`, `monthEndISO`, and `formatCivilDate` to show a calendar day or month in any zone; `utcDateISO` for zone-free `Date`s stored as UTC (spreadsheet cells); `toDateOnlyString` and `parseDateOnlyString` for the local-midnight `Date`s of date pickers and the plan grids.
  - `check:date-boundaries` ratchets the rest down: per file outside `lib/dates`, zone literals, `toISOString().slice(0, 7 or 10)` (or `substring`), the host month or day of now (`format(new Date(), "yyyy-MM...")`, `new Date().getFullYear()`, `getMonth()`, `getDate()` and their UTC forms), hand-built `T00:00:00` strings and `formatToParts` (comments not counted). Baseline `scripts/date-boundaries-baseline.json` only goes down.
- Date parsing: `parseDateSafe` (local midnight) and `parseDateNativeSafe` (UTC midnight) are **not** interchangeable. Swapping them shifts dates by a day.
- Email text: `normaliseEmail` and `displayNameFromEmail` in `lib/email/address`. Identity (aliases, primary address) stays in `lib/codex/rosterResolve`.
- `fy` always means the Australian financial year **ending** year.

## Navigation

`lib/nav/routeManifest.ts` is the single source of truth for sidebar groups, labels, titles, breadcrumbs and command-palette destinations. `AppSidebar`, bottom nav, `CommandPalette` and `DynamicBreadcrumbs` all derive from it. Never build a parallel nav map.

## Caching

Three mechanisms, all per-lambda unless noted. Prefer an existing one over a new one.

1. Coalesced module TTL caches — `clientsCache` (10 min, invalidated on client writes), `publishersCache` (10 min), `mediaPlanVersionsCache` (60 s), `mediaPlansListCache` (60 s), `publisherKpiCache` (10 min), `mediaContainerBestPracticeCache` (10 min). All serve stale on failure.
2. `unstable_cache` (survives lambdas) — pacing rows 4 h under tag `pacing-campaigns`, global spend 300 s.
3. Browser — `coalescedGetJson`, default 60 s TTL; collapses Strict-Mode remounts and parallel same-URL callers.

Do not reintroduce background/fire-and-forget refresh. It was removed on purpose: serverless suspension caused phantom timeouts.

## Testing

- Unit and contract tests live beside the code in `lib/**/__tests__/`.
- How `npm test` counts node:test results (`scripts/run-tests.mjs`):
  - "ran", "skipped" and "todo" in the last line count tests (`details.type` test) plus suites skipped whole. The TAP `# tests` line comes from Node and can differ.
  - Per file the runner also keeps tests started (`test:enqueue`), results (every `test:pass` and `test:fail`, suites included) and the file's own `test:summary`. A file fails the run when it exits non-zero or times out, when its summary never arrives, or when results are fewer than tests started. A file with no test fails too.
  - A file that touches nothing a neighbour can see shares one process with the other such files in its folder (`canShareProcess`, I-590); every other file runs in its own child process. Each process has a 5-minute cap and no forced exit, so a test after a top-level `await` still runs. Do not add `forceExit` back.
  - Output is quiet: only failures print, in full, then the count lines. `RUN_TESTS_VERBOSE=1` lists every test; `RUN_TESTS_TIMING=1` prints own-process and shared timings.
  - A file that keeps a handle open (a pool, an interval) fails at 5 minutes: close it in `after`. The runner then exits 10 s after its result, even if that child ignores SIGTERM. A grandchild a test spawned is not stopped.
  - Every child starts in UTC. A date test whose subject only the browser runs puts `import "@/lib/testing/melbourneZone"` above its other imports, so the subject loads in Melbourne (an assignment in the file body runs after static imports load). A subject the browser and the server both reach takes `import "@/lib/testing/bothZones"` instead: the runner runs that file in Melbourne, then again in UTC (1.5 to 3 minutes more on a shared 2-core box), and prints a second summary line for the UTC pass. A server-only subject takes no pin. INVARIANTS has the rule.
  - The pin needs a process per file. Vitest runs each file in its own process (forks pool, isolate on: do not change either), so the pin does not leak; under the threads pool the pin throws. With isolate off a pin leaks into the files after it.
- `npm run typecheck` (`tsc --noEmit`) and `npm run lint` before any handover.
- Guard order (ponytail): a type, then one choke-point function, then a module boundary (`import/no-restricted-paths`), then an eslint selector, and a text scan only when none of those can hold the rule. The C-200 Codex boundary is the house example (`scripts/codex-boundary.mjs`). A `check:*` scan catches mistakes, not adversaries: when review finds a missed shape, move the code behind the choke point rather than widen the scan.
- `check:any-ratchet` holds a per-file count of `: any`, `as any`, `any[]`, `any` as a type argument or union member (`Record<string, any>`, `Promise<any>`, `string | any`), `type T = any`, and `@ts-ignore` / `@ts-expect-error` / `@ts-nocheck` outside tests (`scripts/any-ratchet-baseline.json`). It only goes down: `--update` lowers it, never raises it. Type new code with the real type or `unknown` plus a narrow.
- `check:knip` (CI) fails on a new unused file, unused dependency, unlisted dependency, unused export, unused exported type or duplicate export; known ones are in `scripts/knip-baseline.json`, which only shrinks (`--update`). Moving or renaming a file drops its dead exports (baseline keys hold the path); `--reseed` only with a `knip.json` or include change, named in the commit; a reviewer checks any baseline line a commit adds. A sweep of baselined exports keeps out validation, auth, rbac, billing guards and Ava privacy code, and asks Luke before cutting a validation schema. Export only what another module (or a test) imports. `knip.json` hides no package except `eslint-config-next` (loaded through FlatCompat, which knip cannot follow). Delete or wire up a file rather than adding it to `ignore`.
- 115 npm scripts exist — check for a targeted one (`test:line-item-attrs`, `test:approvals`, `test:shadow-diff`, `test:save-plan`) before writing a new harness.
- Suites that import `db/` preload `scripts/test-shims/register-server-only.mjs` so `import "server-only"` is a no-op outside Next. Copy that pattern rather than removing the import.
- Two different schema checks, and they answer different questions. `npm run db:generate` must produce an **empty diff** — that proves nobody edited `db/schema/*.ts` without regenerating the snapshot. It does **not** prove the mirror matches Postgres, because the baseline is generated from the TypeScript. For that, run `npm run db:drift` against the applied database before any handover that edits the mirror. Mirror-ahead columns are a deploy blocker (FATAL banner, exit 1). Never apply the file `generate` produces. Fixture coverage: `npm run test:db-drift` (CI).

## Git

`localhost` is the working trunk. `main` is the deploy target and is **cherry-pick only** — it auto-deploys to Vercel. No other branches, no direct commits to main, no force-push. Conventional Commits. Full law in `/BRANCHING.md`.

On this project **redeploy is the promote** — a Vercel env var set after a build does not reach that build.

## Finance row action grammar

On every finance row, controls follow a locked three-way split. Do not add a fourth kind.

| Kind | What it is | Rule |
|---|---|---|
| **Pill** | A state | Never clickable. Always first on the action line. Invoicing uses `BillingStateBadge` (seven values: `ready` \| `approved` \| `sent_to_finance` \| `drafted` \| `issued` \| `paid` \| `overdue`). In Xero uses the match outcome (`Differs` \| `Missing` \| `Extra` \| `Agrees`) in the same slot — not a second billing-lifecycle palette. |
| **Button** | The one action that moves this row forward | Labelled as the next step. Everything else goes in the overflow menu. |
| **Icon / document control** | Opens a file or opens the menu | Never changes state. The invoice download is labelled `📄 Invoice` and renders only when a PDF exists — never disabled, never "coming soon". |

Layout is `RowActionLine`: pill → optional context text → spacer → primary button → document control → ⋯. Callers do not choose the order. Overflow is `RowActionMenu`; disabled items stay visible and expose `disabledReason` on hover — a missing action is confusing, a disabled one with a reason is informative.

**Three-way test:** if it is a state, it is the pill; if it moves the row forward, it is the button; if it opens a file or a menu, it is the document control or the ⋯. If none of those fit, stop — do not invent a fourth control.

Primitives: `components/finance/RowActionLine.tsx`, `RowActionMenu.tsx`, `InvoiceDocumentButton.tsx`. Mounted callers: Clients billing `/finance/invoicing` (one line per `invoice_key`), In Xero `/finance/in-xero` (one line per match row), and Owed `/finance/owed` (same primitives in **table cells**, never cards, never a primary). Do not wire a parallel chrome. Invoicing funnel tiles use the same vocabulary as the pills (Ready to approve · Approved · Sent to finance) so the tiles and the rows teach each other. Approved rows also mount Un-approve as a Button (confirm; reverse of Approve) — not a fourth chrome kind.

## Twin wizard headers

Create (`/mediaplans/create`) and edit (`/mediaplans/mba/[mba_number]/edit`) share `PlanWizardHeader` inside `PlanWizardShell`. The top bar owns the breadcrumb. Do not add a second one on either mega-page.

| Row | Create | Edit |
|---|---|---|
| Primary | `PageHeader` title + lede only (no actions slot) | Title "Edit" plus the campaign name as the serif accent, and the client / MBA / published-version lede |
| Secondary | AVA skill actions | Version pill · trail (`describeVersionHeaderTrail`) + version picker, plus AVA skill actions |
| Rail | steps · Draft Summary · status panel | steps · Campaign tools (edit only: Creative, Trafficking) · Draft Summary · status panel |
| Campaign Details card | Heading + date presets; Campaign Status field is the only status control | Same |

Never a third title row. Long client / campaign names wrap (`break-words`, `min-w-0`).

Step 01 `#campaign-setup` on both pages uses the same frame (`rounded-frame … shadow-e1 sm:p-5`), inner `#builder-section-campaign` card (`overflow-visible rounded-card … bg-surface-panel`), and field grid (`md:grid-cols-2 xl:grid-cols-4`). Create may carry `data-create-step` (no consumer); edit must not. Edit keeps `mp_plannumber` in the field grid and does not mount `PlannerCreateTargetsStrip`. Edit bootstrapping paints that same `#campaign-setup` frame inside `PlanWizardShell` (rail placeholder + content column) so xl swap does not shift width. Pin: `lib/mediaplan/__tests__/postgresSavePayload.integration.test.ts`. Do not rebuild this chrome as a second shared component unless both pages are extracted together.

## Claude

Claude calls go through `lib/ava/modelConfig`. Profiles are `chat` and `report` (`anthropicParamsFor`). Do not read `ANTHROPIC_MODEL` or hard-code a model id, effort, or `max_tokens` at the call site. Opus 5.5 keeps adaptive thinking on — never send `thinking: { type: "disabled" }`. Assistant turns in the tool loop go back with their full content array, thinking blocks included.

## Change protocol

One prompt = one commit = one gate review. Claude and Cursor propose; a human applies. Anything ambiguous is reported, not guessed.
