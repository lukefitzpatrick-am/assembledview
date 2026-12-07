# Discovery: S3 phase 2, one save and one plan form

Status: proposed, waiting on Luke. Read only: nothing here is built.

Follows `DISCOVERY-s3-plan-form-merge-2026-11-29.md`. Batches 1 to 6, 7a and 8 are built. Batch 6 was cut down because only about a quarter of the two saves match, and Luke chose "shared save steps now, one save later". This page plans the rest: one save function and one form component.

## Where things stand

Both pages now share these modules in `app/mediaplans/_form/`:
- channel state (`usePlanChannels`)
- manual billing Prebill and recalc (`manualBilling`)
- the billing Excel (`billingScheduleExcel`)
- the AVA page context, KPI save and downloads (`planPageContext`, `planKpis`, `planFileDownloads`)
- what happens with the save answer (`savePlanResponse`)
- the step headings (`PlanStepHeading`)
- the earlier B52 modules (save preflight, builder issues, partial MBA and others)

Still written twice, measured on line similarity:

| Block | Create | Edit | Alike |
|---|---|---|---|
| Save (`handleSaveAll` and the version save) | about 600 lines | about 950 lines | about 26% |
| The page's JSX | about 1,650 lines | about 1,980 lines | about 37%, with no shared run of 20 lines |
| Manual billing open, change, Apply and reset | about 450 lines | about 450 lines | partly |

These differences are real, not copies that drifted apart:
- **Save.** Create writes the master first (`POST /api/mediaplans`), then the version. C-318: a refused first publish leaves a master with no version. Edit saves a version of a master that already exists. It also handles billing overrides, true-ups, the MB-25 reset tombstones, the loaded lines and the Q7 "save then zip" rule.
- **Form.** Edit loads a saved plan: hydration settling, the version picker, partial MBA scope, and channels loading behind skeletons. Create seeds a new plan: MBA number allocation and the held master. The header field names also differ: `mp_client_name` and `mba_number` on create, against `mp_clientname` and `mbanumber` on edit (19 uses on edit, 42 on create). The payload builders read both.

## Options

**A. A shared form hook first, then one form, then one save (recommended).**
- A1. `usePlanForm(mode)` owns the `useForm` setup, the header schema and the header field names. The header names become create's names, and edit maps them at load and save. This also decides D2: the header schema runs on Save and shows its messages (C-354).
- A2. The JSX moves one section at a time, with each section a batch Luke can smoke: Campaign setup, Channel allocation, MBA and billing, Review and files, then the save bar. Each section becomes a component that takes `mode` where the pages really differ. Nothing moves until both pages render it the same way.
- A3. Once state lives in the hook, write `savePlan(mode)`. Create runs its master write inside it, before the line checks run, which fixes C-318. Edit's override and true-up steps become named steps that create skips. Every refusal keeps its order (pinned by `savePreflight` and the C-164 tests).
- Size: about 8 batches. Each changes one section and comes with a review and a smoke.

**B. One save now, form later.** Write `savePlan(mode)` over the two pages as they are. It would need about 60 values passed in from each page, because state still lives in the pages. That is high risk for little gain, and it gets rewritten when the form moves.

**C. Stop here.** Keep the twins, with the shared modules above. The rule in `CLAUDE.md` still applies: move a block to `_form` before changing it.

## Recommendation

A, starting with A1. Confidence 80%. What would raise it: a read of every `mp_clientname` and `mbanumber` use, including AVA field ids and the draft field labels, before the rename. The rename is the step most likely to break something far away.

## Decisions for Luke

| ID | Question | Options | Recommended |
|---|---|---|---|
| P2-1 | Which path? | A, B, C above | A |
| P2-2 | Header field names | A: create's names (`mp_client_name`, `mba_number`) everywhere, with edit mapped at load and save. B: keep both | A |
| P2-3 | C-318 (master with no version) | A: fix inside `savePlan` (A3). B: leave as is | A |
