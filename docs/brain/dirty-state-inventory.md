# Dirty-state inventory (MBA create/edit)

Living inventory (P2-1). Page dirty owned by `lib/mediaplan/mediaPlanDirtyController.ts` + `useMediaPlanDirtyController` (P2-2). Clear-on-SUCCESS is a **preserved property** pinned by `lib/mediaplan/__tests__/mediaPlanDirtyController.test.ts` (P2-3). Characterisation: `hasUnsavedChanges.characterisation.test.ts`, `ExpertApplyDirtyClearOnSave.characterisation.test.tsx`. Prior diagnosis: `docs/superpowers/DIAGNOSTIC-mba-editor-2026-07-31.md` (unsaved section). **C-38** FIXED (OOH Apply lights pending badge).

**Coverage vs confidence estimates:** historic figures such as “78%” were agent self-reports (confidence judgments), not instrumented coverage. Do not treat them as measurements. For readings, run `npm run test:coverage` (Node `--experimental-test-coverage` + Vitest v8) — it reports %, it does not gate. Page create/edit wiring is source-contract tested; V8 coverage applies to the controller module and React adapters only.

## Model (two layers)

Page navigation / Save affordance is **not** react-hook-form `formState.isDirty`. Create and edit share `useMediaPlanDirtyController` → `hasUnsavedChanges`.

Expert Mode has a second, softer flag: `expertApplyPendingPageSave` (“Applied earlier — awaiting page Save”). That badge clears only when the page dirty flag falls **true → false**, via `ExpertApplyDirtyClearOnSave` → `signalMediaPlanPageSaved` → container subscribers (`lib/mediaplan/expertApplyDirtyBridge.ts`).

| Layer | State | Sets when | Clears when |
|---|---|---|---|
| Page | `hasUnsavedChanges` (controller) | `markUnsavedChanges` / `markPassiveChannelChange` / `forceDirty` | `clearDirtyOnSaveSuccess` (save only); `clearDirtyForHydration` (load/gate) |
| Expert soft badge | `expertApplyPendingPageSave` | Expert Apply (`setTrue`) — OOH, Production and the hook | Page-saved window event (driven by page dirty true→false) |

**Clear timing verdict (PROPERTY):** every save-path clear is `clearDirtyOnSaveSuccess` after a successful draft/version/publish step. Failed save / early return / outer catch leave dirty. There is no clear-on-attempt API.

---

## Reference counts (verified)

“~91 edit-page references” is the right ballpark for dirty-signal surface area; exact identifiers:

| Scope | Metric | Count |
|---|---|---|
| Edit | Token hits `hasUnsavedChanges` / `setHasUnsavedChanges` / `markUnsavedChanges` (combined) | **65** |
| Edit | `markUnsavedChanges()` call sites | **25** |
| Edit | `setHasUnsavedChanges(false)` / `(true)` | **6** / **3** |
| Edit | `markPassiveChannelChange()` call sites | **42** |
| Create | Token hits (same three identifiers) | **101** |
| Create | `markUnsavedChanges()` call sites | **58** |
| Create | `setHasUnsavedChanges(false)` / `(true)` | **2** / **3** |

Edit dirty **set** sites are mostly `markUnsavedChanges` / `markPassiveChannelChange`, not direct `setHasUnsavedChanges(true)`.

---

## The 15 Expert dirty sites

No `*Container.tsx` file holds local `expertApplyPendingPageSave`: `useMediaChannelContainer` owns it for all 20 channels via `MediaChannelContainer` (W5l).

| # | Site | Mechanism | Local expert dirty | Sets pending on Apply | Clears pending |
|---|---|---|---|---|---|
| 1 | `TelevisionContainer` | Shared (W5h): see row 15 | no | via the hook | via the hook |
| 2 | `RadioContainer` | Shared (W5g): see row 15 | no | via the hook | via the hook |
| 3 | `NewspaperContainer` | Shared (W5i): see row 15 | no | via the hook | via the hook |
| 4 | `MagazinesContainer` | Shared (W5j): see row 15 | no | via the hook | via the hook |
| 5 | `OOHContainer` | Shared (W5k): see row 15 | no | via the hook | via the hook |
| 6 | `CinemaContainer` | Shared (W5f): see row 15 | no | via the hook | via the hook |
| 7 | `DigitalDisplayContainer` | Shared (W5d): see row 15 | no | via the hook | via the hook |
| 8 | `DigitalAudioContainer` | Shared (W5c): see row 15 | no | via the hook | via the hook |
| 9 | `DigitalVideoContainer` | Shared (W5c): see row 15 | no | via the hook | via the hook |
| 10 | `BVODContainer` | Shared (W5d): see row 15 | no | via the hook | via the hook |
| 11 | `IntegrationContainer` | Shared (W5b): see row 15 | no | via the hook | via the hook |
| 12 | `ProductionContainer` | Shared (W5l): see row 15 | no | via the hook | via the hook |
| 13 | `SocialMediaContainer` | Shared (W5a): see row 15 | no | via the hook | via the hook |
| 14 | `InfluencersContainer` | Shared (W5b): see row 15 | no | via the hook | via the hook |
| 15 | `useMediaChannelContainer` → `MediaChannelContainer` | Shared hook + shell | hook owns state; shell renders | yes (hook) | subscribe in hook |

Thin adapters with **no** local pending state (delegate to #15): `ProgDisplayContainer`, `ProgVideoContainer`, `ProgBVODContainer`, `ProgAudioContainer`, `ProgOOHContainer`, `SearchContainer`, `SocialMediaContainer`, `IntegrationContainer`, `InfluencersContainer`, `DigitalVideoContainer`, `DigitalAudioContainer`, `DigitalDisplayContainer`, `BVODContainer`, `CinemaContainer`, `RadioContainer`, `TelevisionContainer`, `NewspaperContainer`, `MagazinesContainer`, `OOHContainer`.

Per-channel Expert **grid** dirty (modal exit confirm) is separate: baseline serialize ≠ current rows. Discard / leave-without-Apply closes the modal and does **not** touch `expertApplyPendingPageSave`. Apply writes form with `{ shouldDirty: true }` (trips page `form.watch`) **and** (except OOH) sets pending true.

---

## Page aggregation — edit

File: `app/mediaplans/mba/[mba_number]/edit/page.tsx`

**Gate:** `navigationHydratedRef` + `markUnsavedChanges` / `markPassiveChannelChange` no-op until hydrated. Gate opens after `allChannelsHydrated && clientBootstrapDone`, then `setHasUnsavedChanges(false)` immediately and again after **400ms**, then `navigationHydratedRef = true`.

**Sets dirty when (after gate):**

| Source | Path |
|---|---|
| Any RHF value change | `form.watch(() => markUnsavedChanges())` |
| Pending billing overrides present | `useEffect` → `markUnsavedChanges` |
| Channel totals change | `channels.<key>.onTotalChange` (`usePlanChannels`) → `markPassiveChannelChange` |
| Channel investment-by-month republish | `handleInvestmentChange` compares via ref, `setState(next)` with a plain value, then `markPassiveChannelChange` — never mark inside a setState updater (render-phase emit) |
| Channel media line items re-publish after first settle | `channels.<key>.onMediaLineItemsChange` → `markPassiveChannelChange` (content change only) |
| Excel `LineItem[]` snapshots change | `channels.<key>.onItemsChange` → `markUnsavedChanges` (Production: `markPassiveChannelChange`) |
| Manual billing Apply | `markUnsavedChanges` |
| Working-draft resume applies channels | `setHasUnsavedChanges(true)` |
| AVA/tooling `handleSetLineItems` (radio/ooh) | `markUnsavedChanges` |
| Campaign date preset bar | `markUnsavedChanges` |

`markPassiveChannelChange` also respects `ignorePassiveDirtyUntilRef` (post-fee quiet window).

**Consumers of the flag:** `shouldBlockNavigation` → `useUnsavedChangesPrompt` (modal + `beforeunload`); `usePlanDraftSession({ dirty: hasUnsavedChanges, subscribeDirty: dirty.subscribe })` — the boolean latches and must stay sticky; autosave timers re-arm on already-dirty controller emits (`editRevision`), not on a false→true flip; Save-draft button gated on dirty; primary Save **not** gated on dirty (pinned by characterisation); `<ExpertApplyDirtyClearOnSave hasUnsavedChanges={…} />`.

---

## Page aggregation — create

File: `app/mediaplans/create/page.tsx`

Same hand-rolled pattern: `markUnsavedChanges` gated by `navigationHydratedRef` (opened on mount; temporarily closed during planner prefill). Per-channel totals, bursts, line items and media lines live in `usePlanChannels` (`app/mediaplans/_form/`, shared with edit): each container callback compares by content against the newest value outside setState and writes and marks only on a change. Create marks totals, changed media lines and items with `markUnsavedChanges` (12 channels pass `channels.<key>.setItems` to the container, so their items never mark); edit marks totals and production items as passive, other items with `markUnsavedChanges`, and settles channel hydration on every media lines callback. Manual billing Apply and draft resume use `forceDirty`. Same Expert bridge mount. Primary Save not gated on dirty; draft save is.

---

## Dirty-clear inventory (SUCCESS vs ATTEMPT)

| Site | Mechanism | Sets dirty when | Clears dirty when | SUCCESS vs ATTEMPT | Notes |
|---|---|---|---|---|---|
| Edit `handleSaveAll` working_draft branch | `clearDirtyOnSaveSuccess` after `planDraft.saveDraftNow()` | — | After draft save succeeds | **SUCCESS** | Early return on draft failure; dirty kept |
| Edit `handleSaveAll` save success | `clearDirtyOnSaveSuccess` then optional `exitAfter` navigate | — | After save + KPI/approval side paths that reached success | **SUCCESS** | Download only when `download: true`; stay on page by default. Failures return from `handleSaveAll`; the outer `catch` does **not** clear (characterisation + P2-3). The Xano path is gone (B5) |
| Edit `handleSaveAll` entry / early returns | none | — | — | **ATTEMPT does not clear** | Hydration hold, clients error, duplicates, billing-overrides block, user cancels overspend confirm |
| Create `handleSaveAll` | `clearDirtyOnSaveSuccess` after version save | — | After `handleSaveMediaPlanVersion` returns `"ok"` | **SUCCESS** | `"failed"` (0-line publish, stale base, missing buy type or burst dates, other save error) returns before the clear, form reset, side effects and navigation; the page stays on create and the held master is reused (C-164, B5a). Throws: catch, no clear. Publish retry is gone (B5) |
| Edit hydration gate effect | `clearDirtyForHydration` ×2 | — | When channels + client bootstrap ready (+400ms) | **LOAD / gate** | Not a save; can true→false-fire Expert bridge if dirty was already true |
| Edit form `reset` on plan load | `clearDirtyForHydration` + gate closed | — | Data load | **LOAD** | |
| Expert Apply (14 + hook) | `setExpertApplyPendingPageSave(true)` | Apply | — | n/a (sets soft badge) | Also dirties page via `form.setValue(…, { shouldDirty: true })` + watch |
| Expert badge clear (all subscribers) | `subscribeMediaPlanPageSaved` → false | — | When page dirty true→false | **Coupled to page clear** | Includes accidental clear-if-any; not discard |
| Expert modal discard | close modal | — | Does **not** clear page dirty or pending badge | **DISCARD (modal only)** | Unapplied grid edits only |
| Unsaved dialog Leave | `confirmNavigation` | — | Does not clear flag (navigates away) | **NAVIGATION** | |
| Unsaved dialog Save | calls `handleSaveAll` | — | Only if save succeeds | **SUCCESS** (indirect) | |

---

## ExpertApplyDirtyClearOnSave + bridge

```
Expert Apply
  → form.setValue(..., { shouldDirty: true })  → form.watch → hasUnsavedChanges=true
  → setExpertApplyPendingPageSave(true)         → badge "Applied earlier — awaiting page Save"

Page Save SUCCESS (or any true→false of hasUnsavedChanges)
  → ExpertApplyDirtyClearOnSave effect
  → signalMediaPlanPageSaved()  // window Event "av-mediaplan-page-saved"
  → each container/hook subscribeMediaPlanPageSaved → setExpertApplyPendingPageSave(false)
```

`ExpertApplyDirtyClearOnSave` exists because soft-badge bookkeeping once drifted from page Save: the bridge is a single true→false edge detector so badges clear when the page actually goes clean, without each container listening to Save internals.

**Hazard (characterised):** any accidental `hasUnsavedChanges` true→false (failed-save bug, hydration re-open) also clears Expert badges. Today’s edit outer catch does not clear dirty.

---

## C-38 — OOH gap (FIXED)

`OOHContainer.handleExpertApply` set `setExpertApplyPendingPageSave(true)`. Since W5k OOH runs on `useMediaChannelContainer`, which sets it (row 15); the characterisation loop covers the hook.

---

## Out of scope (other dirty domains)

PublisherKpiForm / ClientKpiSection `dirtyIds`, TargetGrid `dirtyKeys`, finance `SectionScopeBar.isDirty()`, `DebouncedWeekQtyInput` local `dirtyRef`, billing “unsaved” provenance labels (MB-21). Not MBA page Save.

---

## Related tests & docs

- `lib/mediaplan/__tests__/hasUnsavedChanges.characterisation.test.ts` — bridge, 13+hook Apply setTrue, OOH omission, page contracts, failed-save keeps dirty
- `components/mediaplans/__tests__/ExpertApplyDirtyClearOnSave.characterisation.test.tsx` — true→false edge only
- `docs/brain/KNOWN-ISSUES.md` C-38
- `docs/brain/modules/media-plans.md` — dirty-on-load gate note
- `docs/superpowers/DIAGNOSTIC-mba-editor-2026-07-31.md` — Q3 dirty-on-load mechanism

---

## Other forms (UX2)

Outside the plan pages, unsaved edits come from react-hook-form's `formState.isDirty`, never a hand-rolled flag.

- Scope of work create and edit (`app/scopes-of-work/create/page.tsx`, `[id]/edit/page.tsx`): `useUnsavedChangesPrompt(isDirty && !isSaving)` with `components/ui/UnsavedLeaveDialog.tsx` (Keep editing / Leave). Edit calls the hook above its loading return.
- Client details and publisher details slide-overs: `EditClientForm` and `EditPublisherForm` report `onDirtyChange`; `SlideOver` takes `dirty` and asks (`useConfirm`, Discard / Keep editing) before Esc, the overlay or X closes it, and warns on tab close. `EditClientForm` resets to the saved values after a save; `EditPublisherForm` is remounted by its key. Test: `components/ui/__tests__/SlideOver.dirty.ux2.test.tsx`.
- `useUnsavedChangesPrompt` lets the one popstate that a confirmed browser Back causes through (the flag is set after the reset and cleared on use); a leave dialog's Leave must not also fire its Stay (`UnsavedLeaveDialog` uses a plain button, not `AlertDialogAction`). Test: `hooks/__tests__/useUnsavedChangesPrompt.back.ux2.test.tsx`.
