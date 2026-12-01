# Plan version Changes panel

Status: built 1 Dec 2026 on Luke's ask ("move through different media plans to see changes, but only on saved changes"). Waiting on his smoke.

## What exists

- Every save is a kept `media_plan_versions` row (Luke, 29 Nov). Unsaved typing never becomes a version.
- The edit page's "Load version" picker loads an old version into the editable form. That shows the old version, but not what changed, and a save from it makes a new version.
- Nothing shows the difference between two versions. `lib/finance/scheduleDiff.ts` diffs billing schedules only and no screen uses it.
- Who saved a version: `published_by` is set on publish only. Save publishes by default, so most versions carry a name. A version saved without publishing records no person, and the panel says so.

## What was built

- **Pure diff** `lib/mediaplan/versionChanges.ts` (`diffPlanVersions`). Plan fields: campaign name, status, dates, budget, brand, client contact, PO number, fixed fee. Lines, matched by `line_item_id`, are added, removed or changed. A changed line shows its channel, publisher, platform, market, buy type, bid strategy, the fixed cost and fee flags, total budget, first start, last end, burst count, rate and total deliverables. Budgets are summed as entered, with no media or fee split.
- **Read** `lib/data/readPlanVersionChanges.ts`. It reads one version and the saved version before it, with only the columns shown and the two versions' lines. It writes nothing.
- **Route** `GET /api/mediaplans/mba/[mba_number]/changes?version=N`. It is staff only (`requireRole(["admin"])`), like the edit page and plan save. It shows unpublished versions too, so a client, who sees only published versions, must not reach it.
- **Panel** `app/mediaplans/_form/PlanVersionChanges.tsx`. A "Changes" button beside the version picker on the edit page opens a side panel on the loaded version, with Previous version and Next version buttons. It is read-only: it never touches the form or saves.

## Decisions made in the thread (told to the coordinator)

- **Previous and next are included.** They step through the saved versions in order, each compared with the one before it.
- **Who sees it:** staff only, on the edit page. It is not on the client dashboards or any client route.
- **Comparing any two versions** (not just neighbours) is left out. Stepping covers "move through", and comparing any two can follow if Luke wants it.

## Not in scope

- Billing schedule months and fee snapshots per version.
- Recording a name on unpublished saves. That needs a column, and the admin audit log work (security thread) covers who did what.

Confidence: 90%. It reads existing data only and its behaviour is pinned by tests. Luke's smoke confirms the layout.
