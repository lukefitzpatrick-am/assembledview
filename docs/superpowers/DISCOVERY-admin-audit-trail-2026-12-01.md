# Admin audit trail (security review L4)

Status: built (option C, both phases) on 1 Dec after Luke answered 78 to 81; waiting on his smoke and SQL 0136.
Date: 2026-12-01
Brain: `docs/brain/MAP.md` (finance, admin), `docs/brain/modules/finance.md`, `docs/brain/INVARIANTS.md` (plan versions are the audit trail of plan changes), `docs/brain/KNOWN-ISSUES.md` C-14 (period amend audit), C-389 and C-431 (relabel log), C-493 (finance edits actor).

## The question

When a staff member changes money, access or settings, can we later say who did it, when, and what changed? Today the answer depends on the screen.

## What is recorded today (live, read only, 1 Dec)

| Area | Where | Actor | Before and after |
| --- | --- | --- | --- |
| Plan content | every save is a new `media_plan_versions` row (Luke, 29 Nov: keep every version) | yes | yes, by version |
| Billing status changes, Xero match, approve, unapprove, notes, send to accounts | `finance_edits` (816 rows) | yes on 812; the 4 without are from May (accrual reconcile) | field level |
| Version billing diffs | `finance_edits` `version_create_diff` | yes | line level |
| Period amend after lock | period sheet v2 plus amend reason (C-14) | yes | yes |
| Relabels and client aliases | `delivery_relabel_log` | yes | payload |
| View as client | `view_as_audit` | yes | n/a |
| M365 provisioning | `m365_provisioning_log` | yes | outcome |
| Deleted live records | `deleted_records_archive` | no (batch key) | full row |

## What is not recorded

Found by the security review and checked in code on 1 Dec:

- Money with no row at all: billing record edit (`PATCH /api/finance/billing/[id]`), billing line create, edit and delete (`/api/finance/billing/line-items`), Xero contact links, the finance period run, and client fee rate delete.
- Money with a soft row: `writeFinanceAuditEdits` logs and carries on if its insert fails outside a transaction, so the change can stand with no record.
- Access and settings: Admin > Users invite, role change and delete; feature switches; client and publisher settings; and the other admin screens. 99 write routes are admin or finance-admin only, and 9 of them write an audit row in the route itself. Some others write one in a helper, so the exact gap needs a line-by-line pass in the build.

## Options

**A. Money only.** Add `finance_edits` rows, in the same transaction as the change, for the six money gaps above, and make the audit insert fail closed (no row, no change). No new table. About 6 commits.
Covers the questions accounts will ask. Leaves access and settings changes unrecorded.

**B. One admin log for every admin write.** New table `admin_audit_log` (who, when, route, method, target id, result status; no request body). A small wrapper on each admin write route writes it, and a guard test fails if a new admin write route lacks it (the same pattern as the billing staff-gate guard). One migration (SQL 0136, Drizzle next free), about 8 commits.
Answers "who changed this and when" everywhere. Does not say what the old value was.

**C. Both (recommended).** B for every admin write, plus A for money, where the old and new values matter. About 12 commits in two phases: B first (it is mechanical and covers access changes, including role changes), then A.

**D. Database triggers.** Old and new row for chosen tables, with the actor passed in per transaction. Most complete, but every write path would have to set the actor inside a transaction, and many do not run in one today. Not recommended now.

## Recommendation

C, B first. Confidence 85%. It reaches 90% once Luke answers these:

1. **Store request bodies in the admin log?** Recommend no: who, what, when and the target id only. Bodies can carry personal data, and money already gets before and after through A.
2. **If the admin log insert fails, block the change?** Recommend no for the admin log (log the failure and carry on), and yes for money (A). A broken log table should not stop staff from working, but money should never change unrecorded.
3. **Who can read it?** Recommend admins only, on a new Admin > Audit page with filters by person, date and screen, built after the log has run for a week.
4. **How long to keep it?** Recommend forever, the same as plan versions. The rows are small (a busy day is a few hundred).

## Luke's answers so far (1 Dec)

- The audit log is visible to admins only (question 3).
- Record saved changes only, never typing that is not saved (fits question 1).
- "We should be able to move through different media plans to see changes, but only on saved changes." See the next section.

## Stepping through a plan's saved versions

What exists (checked in code, 1 Dec):
- Every save is a new version, and all are kept (Luke, 29 Nov). Unsaved typing never becomes a version (the working-draft path is suspended, C-78).
- The plan edit page has a "Load version" picker (`app/mediaplans/mba/[mba_number]/edit/page.tsx`, `handleVersionSelect`). Picking one asks "Unsaved changes on this page will be lost" and loads that version into the form. You can see an old version this way, but not what changed, and the form is then editable, so a save makes a new version from it.
- `lib/finance/scheduleDiff.ts` already diffs two billing schedules (line added, removed, amount changed by month). It fed `finance_edits` `version_create_diff` rows, last written 29 Jul.
- Nothing shows the differences between two versions.

Smallest useful version (proposal): a read-only "Changes" panel on the edit page. Pick a version and it lists what changed from the version before it: lines added and removed, by line item id; changed budget, dates, buy type, rate and deliverables per line; and plan-level fields (campaign dates, status, client fee). Each version shows who saved it and when. No migration, no new writes, admins only like the rest of the edit page. It reads the two saved versions through the existing version reads, and the diff is a pure helper with tests. About 4 commits.

Where it belongs: the plan forms thread. It sits on the edit page, which that thread is merging into `app/mediaplans/_form/`, so building it here would collide. This thread can supply the pure diff helper and its tests if that thread wants it.

## Build outline (after approval)

Phase 1 (B): migration `admin_audit_log` (RLS on, no policy; `ava_readonly` no grant); `lib/audit/adminAudit.ts` with `withAdminAudit(handler, { action })`; wrap the admin write routes area by area; guard test over `app/api/**/route.ts`; brain: DATA-MODEL, db/README, INVARIANTS line, KNOWN-ISSUES row.
Phase 2 (A): the six money gaps write `finance_edits` in the same transaction; `insertEdits` fails closed when given a transaction; tests per route.

Not in scope: changing what plan versions record, AVA's own action log (its own pack), and reading old Auth0 logs.
