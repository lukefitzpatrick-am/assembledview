# S3: finish merging the plan forms (29 Nov 2026)

Status: approved by Luke (29 Nov 2026: go on all batches, D1 to D4 as option A). Built: batches 1 to 6, 7a (step headings) and 8. Batch 6 was cut to the shared save steps (Luke, 29 Nov: shared steps now, one save later). The rest of batch 7 and the single save are re-planned in `DISCOVERY-s3-phase2-one-save-one-form-2026-11-29.md`.

Decisions already made: S33 A (one plan form), V19 A (billing names everywhere), V36 A (`expert_package_quantity` on and `publish_validation` off until S3). Base: `main` at `e86a93b`. Built on a session branch because the cloud session can push only there; the pack applies to `localhost` with `git am`.

## 1. Where the merge stands

B52 moved the save refusals, builder issues, channel record, fee seed, burst overlap, partial MBA, MBA scope on load, the alias merge identity, draft downloads and AVA DOM actions into `app/mediaplans/_form/`. The pages are still 8,306 (create) and 12,401 (edit) lines. C-280 lists what is still twice.

What still differs, and blocks one form:

| Difference | Create | Edit | Batch |
|---|---|---|---|
| Visible channel names | "Prog Display", "Digi Display", "Newspapers", "search container" (toggle catalog and loading text) | `MEDIA_TYPE_LABELS` names ("Programmatic Display", "Digital Display") | 1 |
| Per-channel state names | `digiDisplay*`, `magazine*` | `digitalDisplay*`, `magazines*` | 1 |
| Over budget question order | once, after the AA prompt | before the AA prompt, then again (C-350) | 2 |
| Per-channel state, total, burst and fee handlers | about 250 lines each | same | 3 |
| Manual billing handlers (open, change, Prebill, reset, Apply) | about 600 lines | about 600 lines | 4 |
| `getPageContext`, KPI persist, MBA and AA downloads | about 350 lines | about 350 lines | 5 |
| `handleSaveAll` and the version save | about 700 lines | about 1,060 lines | 6 |
| Header form field names | `mp_client_name`, `mba_number` | `mp_clientname`, `mbanumber` | 7 |
| Header schema never runs (C-354) | yes | yes | 7 |
| JSX return; step headings (UX finding 4) | about 1,680 lines, 4 headings | about 2,030 lines, 2 headings | 7 |
| Package quantity has no card input (C-168 a, C-301) | | | 8 |

## 2. Batches

Each batch is its own commit set and gate review. Each runs typecheck, lint, `node scripts/run-tests.mjs app/mediaplans` and the page-source suites under `lib/mediaplan/__tests__` (BLAST-RADIUS row for `app/mediaplans/_form/*`). `npm run test:all` once at the end of the phase.

1. **V19 A, one set of channel names (built).** Both pages show `MEDIA_TYPE_LABELS` names (the billing names) in the toggles, accordion and loading text, from `CREATE_MEDIA_TYPE_CATALOG`. Per-channel state on both pages uses the billing key (`digiDisplayLineItems`, `magazinesMediaLineItems`, `socialMediaTotal`). Also the channel container and expert grid titles. Names only, with one saved-value effect: create's Production type options follow the page labels, so a create Production line saves `Programmatic Display` where it saved `Prog Display` (edit already offered those values; finance reads both). No payload key or library name changes. AVA page context labels change with the toggles (labels only; fetch keys unchanged). No switch: a naming fix, not new behaviour.
2. **C-350 (built).** Edit asks the over budget question once, after the AA publish prompt, as create does. A fix to a wrong result, so no switch.
3. **Per-channel state into `_form/usePlanChannels.ts`.** One hook returns a `PlanChannelRecord` of items, bursts, total, fee total and media line items with their handlers. Edit adds its loaded lines. Unblocked by batch 1. Not a pure move: the handlers differ today. Create marks the plan dirty on every container callback and keeps totals in refs (`applyChannelTotalPair`); edit writes only on a real change (`setIfChanged`), marks container recalculations as passive changes, and settles channel hydration on the first media line callback. The hook takes edit's write-on-change rule for both pages (a callback with the same value no longer marks create dirty), with hydration settling only in `mode: "edit"`. Luke smokes create's unsaved changes prompt after this batch.
4. **Manual billing handlers into `_form/manualBilling.ts`.** Pure functions over the working schedule, `mode` where the pages really differ.
5. **`getPageContext`, KPI persist and downloads into `_form`.**
6. **One save: `_form/savePlan.ts`.** `handleSaveAll` and the version save, with `mode`. Keeps every refusal and its order (pinned by `savePreflight` tests).
7. **One form component: `_form/PlanForm.tsx`.** Header field names unified, the header schema decided (D2), all four step headings on both pages. The page files keep only what they load or seed. The two wiring pins (C-280) are deleted here.
8. **S3, package quantity.** See D3. After it, `publishValidation.ts` reads the typed quantity and the `shortcut:` comment goes. V36: `publish_validation` keeps `requires: expert_package_quantity` until the grids save the typed quantity (D4).

Batches 3 to 7 are moves, not behaviour changes: no switch. Batch 8 is new behaviour and goes behind a new switch, off by default.

## 3. Decisions

| # | Question | Options | Recommended | Confidence |
|---|---|---|---|---|
| D1 | V19 A covers the code's state names as well as screen labels | A: yes, billing keys in state and labels (C-280 says the naming blocks one hook). B: labels only | **A**, built on the branch for Luke to confirm before the pack is applied (B undoes the state renames only) | 90% |
| D2 | The header schema (C-354) | A: run it on Save and show the messages under the fields, beside the save rail. B: delete the unused messages | **A** | 85% |
| D3 | Where a typed package quantity lives | A: the card input writes the existing `bursts[].calculatedValue` for package lines (no change to the `bursts` contract). B: new `packageQuantity` and `packageUnit` fields in `bursts` (every consumer changes: pacing, billing, finance, Snowflake, exports) | **A** | 80%: needs a check of how OOH and Cinema cards re-derive package (C-168 a) |
| D4 | After batch 8, can `publish_validation` drop `requires: expert_package_quantity`? | A: no, keep it until owners fix the SQL 62 rows and the grids save the typed quantity. B: drop it | **A** | 85% |

## 4. Risks

- The pages are large and wired by hand. A missed rename is a type error (both pages compile against `PlanChannelRecord`), so `tsc` catches batch 1 and 3. Behaviour in batches 4 to 7 is caught only by tests and Luke's smoke.
- No browser smoke by AI. Each batch needs Luke's smoke of create and edit before its commit command.
- Other threads (pacing S7 part 2, S8, credits S11, V48 billed months) may touch the save path. Batch 6 waits until those land, or merges with them.
