# Dynamic API route gate inventory (O6 / SEC-10)

Input for the **T6 RLS** design decision on the two-role surface (`admin` | `client`).
Static code review — **SEC-G morning answers applied**; **live probe still pending**.

Generated on `localhost` (O6). Re-verify after any new `app/api/**/[param]/route.ts`.

## Legend

| Verdict | Meaning |
|---|---|
| OK | `[id]` gate matches (or is stricter than) the collection / peer |
| GATED (O6) | Was a clear GAP; gated with the sibling's existing helper |
| GATED (SEC-G) | Was AMBIGUOUS; gated per Luke's recorded morning answers |
| INTENTIONAL | Split vs collection is deliberate — do not "align" by applying collection `requireRole` |
| N/A | Catch-all / signed URL / intentional no-session pattern |

Helpers in play: `requireRole` / `requireAdmin` / `requireFinanceAdmin` / `checkClientMbaAccess` / `resolveClientMbaScope`.

## Inventory

| route | method | collection / peer | collection gate | [id] gate | verdict |
|---|---|---|---|---|---|
| `scopes-of-work/[id]` | GET | `scopes-of-work` GET | `requireRole(admin)` | `requireRole(admin)` | **GATED (O6)** |
| `scopes-of-work/[id]` | PUT | `scopes-of-work` POST | `requireRole(admin)` | `requireRole(admin)` | **GATED (O6)** |
| `campaigns/[mba_number]` | GET | — | — | — | **DELETED (B9, 3 Nov 2026)**. Was a 410 stub (X3) |
| `campaigns/[mba_number]/billing-schedule` | GET | — | — | — | **DELETED (B9, 3 Nov 2026)**. Was a 410 stub (X3) |
| `mediaplans/[id]/mbanumber` | POST | — | — | — | **DELETED (B9, 3 Nov 2026)**. Was a 410 stub (X3) |
| `publishers/[publisherId]` | GET | `publishers` GET | session (middleware) | session (middleware) | OK |
| `publishers/[publisherId]` | PUT | `publishers` POST | `requireRole(admin)` | `requireRole(admin)` | **GATED (SEC-G)** |
| `publishers/[publisherId]/meetings` | GET | Hub ingest peer | `requireAdmin` | `requireAdmin` | OK |
| `media-container-best-practice/[id]` | PUT | collection POST | `requireRole(admin)` + audit stamp | `requireRole(admin)` + audit stamp | **GATED (SEC-G)** |
| `media_plans/television/[id]` | PUT/DELETE | — | — | — | **RETIRED (X2)** — route deleted |
| `media_plans/<channel>` dedicated POSTs | POST | — | — | — | **RETIRED (X2)** — GET-only dual handlers remain |
| `media_plans/[...path]` | GET | catch-all | — | `requireRole(admin)` + dual channel/master reads | OK |
| `media_plans/[...path]` | POST/PUT/DELETE | catch-all | — | `requireRole(admin)`; channel writes 410 | **X2** |
| `media-details/[...path]` | * | catch-all | — | `requireRole(admin)` | N/A |
| `codex/tasks/[id]` | PATCH | `codex/tasks` | `requireCodexInternalAccess` | same, then a task in a private project the viewer cannot see 404 (`hiddenTaskGuard`, B42; every single-task route) | OK |
| `codex/saved-views/[id]` | PATCH/DELETE | `codex/saved-views` POST | `codexFlagGuard`, `codex_saved_views` 404, `requireCodexInternalAccess` | same, then owner only: someone else's shared view 403 `not_owner`, a private one or a missing id 404; 503 before marker `0117_codex_saved_views` | OK |
| `codex/projects/[id]` and below (`members`, `sections`, `sections/[sectionId]`, `sections/reorder`, `sections/[sectionId]/tasks`, `sections/[sectionId]/tasks/create`, `board`, `board-config`, `tasks/[taskId]/complete`, `fields`, `fields/[fieldId]`, `card-fields`, `progress-field` (B42, also `codex_progress_field` 404 before auth; 409 `progress_field_invalid`)) | GET/PATCH/POST/DELETE | `codex/projects` GET, POST | `codexFlagGuard`, `codex_projects` 404, `requireCodexInternalAccess` | same, then a private project not yours (owner, creator or member) or a missing id 404; private, owner and members changes owner or creator only, else 403 `not_owner` (`codex_projects` can't be on before marker `0118_codex_s1_projects`, B48) | OK |
| `codex/agency-summary` (Q670) | GET | `codex/tasks` | `codexFlagGuard`, `requireCodexInternalAccess`, admin role | same, then only tasks the session email may see (private projects) | OK |
| `codex/tasks/[id]/project`, `codex/tasks/[id]/subtasks`, `codex/tasks/[id]/subtasks/reorder` (B40) | GET, POST | `codex/tasks` | `codexFlagGuard`, `codex_projects` 404, `requireCodexInternalAccess` | same, then a missing task, or a task in a private project not yours, 404 (the detail read hides that project instead) | OK |
| `codex/tasks/[id]/followers`, `codex/tasks/[id]/attachments`, `codex/tasks/[id]/attachments/[attachmentId]` (B41) | GET, POST, DELETE | `codex/tasks` | `codexFlagGuard`, `codex_projects` 404, `requireCodexInternalAccess` | same, then a missing or deleted task, or a task in a private project not yours, 404 (followers, attachments and the file itself); attachment delete by the uploader or an admin, else 403 `not_uploader`; adding a follower who cannot see a private project 409 `follower_no_access` | OK |
| `dashboard/[slug]` | GET | client dashboard | — | session + slug / admin | OK |
| `dashboard/[slug]/delivered` | GET | same | — | session + slug / admin | OK |
| `dashboard/[slug]/invoices` | GET | same | — | session + slug gate + `assertClientAccess`; client-role always 404 (retired for client logins) | OK |
| `dashboard/[slug]/[mba_number]/creative` | GET | campaign page | page `notFound` for a client slug/MBA miss | flag off is 404 for every role; session; `getUserClientSlugs` 404 (same as the campaign page); 503 when `V_CREATIVE_PERFORMANCE_DAILY` is missing | OK |
| `dashboard/[slug]/web-report` | GET | client dashboard page | page `notFound` for a client slug miss | `FEATURE_WEB_SEARCH` off is 404 for every role; session; `getUserClientSlugs` 404 for another client; 0098 unpublished uses the default layout | OK |
| `dashboard/[slug]/web-builder` | POST | client edit | `requireRole(admin)` | `requireRole(["admin"])`; a client role is 404 | OK |
| `dashboard/[slug]/web-kpis` | GET/POST | client edit | `requireRole(admin)` | `builderGate`, `requireRole(["admin"])`, `resolveBuilderClient(slug)`; a client role is 404; every write passes the slug's `clientId` and another client's KPI is 404 | OK |
| `mediaplans/mba/[mba_number]` | GET/PUT/PATCH | `mediaplans` list | scope / `requireRole` | `checkClientMbaAccess` | OK |
| `mediaplans/mba/[mba_number]/expected-spend-to-date` | GET | — | — | — | **DELETED (B9, 3 Nov 2026)**. No caller (F7) |
| `mediaplans/mba/[mba_number]/material-instructions` | GET/POST | MBA peer | `checkClientMbaAccess` | session + admin (inline) | OK |
| `mediaplans/mba/[mba_number]/naming-workbook/carry` | POST | MBA peer | admin only, never client | `requireRole(admin)`, client role 403; reads the upload, writes nothing | OK |
| `mediaplans/[id]/download` | GET | generate-pdf | `checkClientMbaAccess` | `checkClientMbaAccess` | OK |
| `mediaplans/mba/[mba_number]/documents` | GET | MBA GET | `checkClientMbaAccess` | `checkClientMbaAccess` | OK |
| `mediaplans/mba/[mba_number]/follow` | GET/PUT/DELETE | `mediaplans/follows` GET | `requireRole(admin)` | `requireRole(admin)` | OK (staff only; clients never follow, 0138) |
| `pacing/line-actions/[id]/undo` | POST | `pacing/line-actions` GET/POST | `requirePacingStaff` (admin, not client) | `requirePacingStaff` | OK (staff only; Mark as actioned, 0140; undo stamps `undone_at`, any staff member) |
| `mediaplans/versions/[id]/billing-schedule` | PATCH | finance peers | `requireFinanceAdmin` | `requireFinanceAdmin` | OK |
| `mediaplans/versions/[id]/documents` | POST | download / pdf | `requireRole(admin)` | `requireRole(admin)` | OK |
| `creative-assets/[id]` | GET/PATCH/DELETE | `creative-assets` | session + `checkClientMbaAccess` (all roles) | same | OK (SEC-G soft-spot closed) |
| `creative-assets/[id]/download` | GET | collection | session + `checkClientMbaAccess` | same | OK |
| `creative-assets/[id]/preview/[[...path]]` | GET | collection | session + `checkClientMbaAccess` | same | OK |
| `creative-assets/[id]/frame` | GET | — | — | signed token (`verifyFrameToken` before any read); middleware lets GET with `exp` and `sig` through with no session (C-310) | N/A |
| `creative-previews/[platform]/[creativeKey]` | GET | — | — | session + `assertStaffOrClientAccess` on `creative_preview_cache.client_id` (any recognised non-client role unscoped, today `admin`; client group must hold the id; null client is staff only; no recognised role 403); 404 with no row | OK |
| `finance/billing/[id]` | PATCH | `finance/billing` | `requireFinanceAdmin` | `requireFinanceAdmin` | OK |
| `finance/billing/line-items/[id]` | PATCH/DELETE | line-items collection | `requireFinanceAdmin` | `requireFinanceAdmin` | OK |
| `finance/forecast/snapshots/[id]/lines` | GET | snapshots list | session + admin (inline) | session + admin (inline) | OK |
| `planning/audiences/[id]` | GET/PATCH | `planning/audiences` | `requireRole(admin)` | `requireRole(admin)` | OK |
| `clients/[id]` | PUT/PATCH | `clients` POST | `requireRole(admin)` | `requireRole(admin)` | OK |
| `clients/[id]` | GET | `clients` GET | `requireRole(admin)` | `requireRole(["admin"])`, same as PUT/PATCH (SEC-19). Client-role (own id or other) and no-role 403 | OK |
| `clients/[id]/platform-accounts` | GET/POST/PATCH | `clients/[id]` PUT/PATCH | `requireRole(admin)` | `requireRole(["admin"])` including GET. Client-role 403 | OK |
| `platform-accounts/advertisers` | GET | — | — | `requireRole(["admin"])` | OK |

**Counts:** dynamic route inventory trimmed by X2 (dedicated channel POSTs + `television/[id]` retired). O6 gated 5 methods; SEC-G publishers/best-practice + creative soft-spot remain; `clients/[id]` GET is admin only (SEC-19), no longer a split.

## Morning answers (SEC-G — applied)

1. **`publishers/*`** — writes (`POST` / `PUT`) → `requireRole(admin)`; GETs stay session-auth (reference data for create/edit).
2. **`media-container-best-practice/*`** — writes (`POST` / `PUT`) → `requireRole(admin)`; keep `_name` audit stamp after the gate; reads stay session-auth.
3. **`media_plans` dedicated mutates** — X2 retired `television/[id]` and all dedicated channel collection POSTs (dead exports / zero browser callers). Live channel writes: `/api/plans/save` only. The editors no longer call the catch-all channel writes (`replaceChannelLineItems` deleted, B5); the admin-gated catch-all stays until B6/B9.
4. **`clients/[id]` GET** — was an intentional split (admin any-id + client own-id). Superseded by SEC-19: admin only, like the collection and PUT/PATCH. The row is the full client record (brain, fees, ad serving rates, `is_test_client`) and no client page calls the route.
5. **Creative soft-spot** — all creative MBA-scoped handlers call `checkClientMbaAccess`; helper itself now scopes **only admin** as unscoped (empty `mba_numbers` on non-admin → 403). Closes empty-MBA non-admin sessions across every consumer of the helper.
6. **Forecast snapshots** — deferred (not in SEC-G apply list).
7. **Codex** — deferred (keep `requireCodexInternalAccess`).

## T6 RLS implications (two-role surface)

- **Admin:** staff tools (SOW, MBA mint, finance, planning audiences, catch-alls, publisher/best-practice writes) → role gate today; Postgres RLS later likely `admin` bypass or service role.
- **Client:** MBA-scoped reads (campaigns, mediaplans/mba, creative, pacing, dashboard slug) → `checkClientMbaAccess` / slug match today; RLS later must encode MBA membership (`mba_numbers` / identifier), not only `role=client`.
- **Reference data** (publishers, best-practice): clients may read (session-auth); only admins write — drives both API gates and RLS policies.
- Live matrix (auth / client foreign / admin) still owed for O6 + SEC-G gates — extend the existing ps1 probe harness when cookies are re-provided.
