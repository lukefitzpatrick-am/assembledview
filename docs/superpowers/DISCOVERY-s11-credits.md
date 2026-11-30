# S11 Adjust with a credit (C-321, C-163, S14 Q2)

Status: BUILT behind `billing_credits` (off), 30 Nov 2026, after Luke accepted every recommended answer below. Luke confirmed answers 3 and 5 himself on 1 Dec 2026 (month raised; the app stays ex-GST for everything); turn on after his smoke. Built as option B; what was built differs from the sketch below in one way: the `credit` choice carries exactly as keep and credits only what open months can't absorb, from the invoiced months it corrects, so the plan schedule's invoiced month shows what the client pays after the credit. No migration.

## The problem in plain words

- A client was invoiced for a month. A new plan version then lowers that month (money moved out, a line cut, a rate drop).
- Today the app has three answers: refuse the publish, "keep" the invoiced month as billed (S2, with the V48 carry once built), or nothing. It has no way to say "we owe the client this back".
- "Adjust with a credit" is shown disabled in the editor and refused on the server (409 `BILLED_MONTHS_CREDIT_UNAVAILABLE`, `lib/finance/billedMonths/choice.ts`). 95%
- The only credit path today is the billing revision underspend "credit" (Q5): a change-log note, no version, nothing in the pack. 90%
- The true-up has a `credit_note` ledger action (`lib/finance/trueUp/service.ts` `recordTrueUpNote`): it records a credit note that accounts already keyed in Xero, against a Xero invoice. It moves no money in the app. 95%
- V48 (`DISCOVERY-v48-keep-as-carry-and-m3q1.md`) refuses a reduction its carry can't absorb in open months, "until S11". S11 is where that remainder goes. 95%
- S14 Q2 A: today an above-plan hold is released only by a finance reason. Once S11 exists, a credit should also release it. 95%

## Rules that bound the design

- The app never writes to Xero. A credit reaches Xero only as a pack row that accounts key by hand.
- No client edits billing. Credits are raised and approved by staff only.
- AVA never changes money. AVA may read credits, never raise or approve one.
- Every plan version is kept as the audit trail. A credit never edits an earlier version; it is its own record, linked to the version that caused it.

## What changed on the release branch (30 Nov, verified)

- `billed_months_choice` is on by default (`defaultOn: true`). So the V48 refusal "a cut below what is invoiced can't be carried, needs S11" (`BILLED_MONTHS_KEEP_FAILED`) is live from the 1 Dec release: planners who cut a line below what is invoiced are refused until S11 ships. 95%
- C-403 approved lines (migration 0126, switch `billing_send_approved_lines`, `lib/finance/approvedPackLines.ts`): an approved record goes out at `approved_amount_cents` with `approved_lines`, and a record whose lines don't add up is left out on the pack's `reapprove` list. A credit record must store `approved_lines` at approval (negative lines summing to its negative amount), or the pack drops it as `lines_not_amount`. 90%
- C-405 (`billedSentSql` attributes Xero rows by client and month, switch `billed_xero_by_client_month`): a keyed credit note read back by `xero_credit_notes` is a negative Xero row and must be attributed to the credit record's MBA and month, not netted against the invoice month by accident. Check in build. 80%
- `loadAccountsPack` order is now: leave out rows already in Xero, apply approved lines, split above-plan holds. A credit record joins before the hold split, so an approved credit can release a hold in the same pack (question 4). 85%
- `xero_credit_notes` is still off by default. 95%
- `finance_billing_line_items.amount` is plain `numeric` with no check (migration 0001), so a negative line fits. 95% (was 60%)
- The V48 keep-as-carry and ad serving refusal are tracked as C-444 (renamed from C-439 when the pack merged).

## How money reaches Xero today (verified)

- The app never writes to Xero (C-404). Send to accounts (`lib/finance/sendToAccounts.ts`, built only through `loadAccountsPack.ts`) emails accounts a CSV and workbook of approved, unsent `media`, `sow` and `retainer` records for one month, then stamps `exported_at`. Accounts key the invoices in Xero by hand. 95%
- So "a credit note to Xero" (C-321 wording) means: the pack lists a credit for accounts to key as a credit note. The app then reads it back. 95%
- C-321 says "the sync reads `/Invoices` only". That is now out of date. The T9 credit note ingest (`lib/xero/creditNotes.ts`, switch `xero_credit_notes`, off unless turned on) pages `/CreditNotes` and stores sales credit notes in `xero_ar_invoices` as negatives. It never matches them to an MBA: a credit note is placed by a hand link on the true-up page. 95%
- `billedSentSql` (`lib/finance/billedSent.ts`) sums `billed_amount_cents`, else `approved_amount_cents`, else `total`, for sent or matched records. It does not refuse a negative amount. 90%

## Where negative money is dropped today (C-163, verified in code)

| Where | What happens to a negative amount | Confidence |
|---|---|---|
| `deriveReceivableRecords.ts` `pushFee` | No ad serving, production or Assembled Fee line at or below 0, while `total` keeps it | 95% |
| `deriveReceivableRecords.ts` line 215 | A month whose media plus services is 0 or less writes no record at all | 95% |
| `deriveReceivableRecords.ts` production | Production rows filtered to `amount > 0` | 95% |
| `scheduleMonthFinanceExtract.ts` lines 123, 221 | Media lines at or below 0 skipped | 95% |
| `scripts/migration/_scheduleTransform.ts` header fee | No `__service__fees` row for a negative header fee (rows mode only) | 95% |
| `lib/finance/revisions/planTrueUp.ts` | Law: no negative cell (throws `RevisionInvariantError`); invoiced input must be non-negative ("Credit notes above the month's invoices need a credit-note action") | 95% |
| `fullScopeGate.ts` / `approvedSlice.ts` (C1, `SAVE_GATE_FULL_SCOPE`) | Compares totals within 1 cent. No explicit negative refusal found, but the slice is built from approved positive schedule cells; not tested with negatives | 70% |
| `abovePlan.ts` `centsAbovePlan` | A $0 or credit record is never held (already safe) | 95% |
| Margin (C-321 "credit on its dated leg") | Not traced in this pass. The fixed cost margin and platform spend margin readers were not read | 50% |

`schedule_months.amount_cents` has no check constraint (migration 0002), so the table itself accepts a negative. 90%

## Options

### A. Credit as a negative cell in the plan

A credit is a negative billing cell in the first open month of a new version. It flows through the blob, `schedule_months`, finance derive and the pack like any other month.

- Touches the cross-domain `bursts` and billing schedule contract (CLAUDE.md hard rule: change every consumer or none). Pacing, dashboards, exports, Snowflake and AA packs all read these schedules.
- Files: `deriveReceivableRecords.ts`, `scheduleMonthFinanceExtract.ts`, `_scheduleTransform.ts`, `planTrueUp.ts` and the revision laws (`planBillingRevision.ts`), `approvedSlice.ts`, `fullScopeGate.ts`, `billedMonths/*`, `savePlan.ts`, `sendToAccounts.ts`, `loadAccountsPack.ts`, the true-up compute, the margin readers, every schedule reader in BLAST-RADIUS rows for `parsePersistedBillingScheduleToMonths`.
- Risk: high. A negative month changes "planned" figures everywhere a schedule is summed. 85%

### B. Credit as its own finance record (recommended)

The plan schedule stays non-negative and shows what the client should pay per month after the change. The money owed back is a separate credit record for the MBA, dated the first open month, with one negative line per plan line and component.

- S2 "credit" choice: the new version applies as is. For each changed invoiced month, per line and component, `credit = invoiced − new` where positive. The total goes on one credit record.
- V48 hand-over: the part of a reduction the carry can't absorb in open months becomes a credit record instead of a refusal.
- Pack: `loadAccountsPack` lists approved, unsent credit records in their own section and CSV rows ("Credit note to raise", referencing the invoice it credits). Accounts key a credit note. `exported_at` stamps as today.
- Read back: with `xero_credit_notes` on, the keyed credit note lands in `xero_ar_invoices` as a negative. Matching it to the credit record (by reference, like the invoice matcher) is a small follow-up; the true-up `credit_note` hand link works meanwhile.
- S14 Q2: an approved credit for the same MBA counts against the hold. A sent credit already lowers billed totals in `billedSentSql` (negative cents). For a credit in the same pack as the held record, count approved, unsent credits too, so both go in one send.
- C-163 readers stay as they are (credits never pass through schedules). The pinned test `negativeSavedFee.b4fix.test.ts` stays.
- Files: `billedMonths/choice.ts` (allow `credit` behind the switch), `savePlan.ts` (write the credit record in the publish transaction), the V48 carry module, `sendToAccounts.ts`, `loadAccountsPack.ts`, `abovePlanHold.server.ts`, `billedSent.ts` (check only), `packRowsFromBillingRecords` (`PACK_TYPES` gains `credit`), the finance hub readers that list `finance_billing_records` by `billing_type` (they must show or skip `credit`), `materialiseFinanceBillingRecord.ts` (must never purge a credit record it did not derive), the true-up compute (counts credit records as billed), Ava's finance summary (`billedSentSql` reader).
- Risk: medium. New record type, no schedule contract change. 80%

### C. Keep credits manual

No credit in the app. Accounts key credit notes by hand. Finance records them with the true-up `credit_note` action. `credit` stays refused; a hold is released by reason only (S14 Q2 stays as built).

- Files: none. Turn on `xero_credit_notes` so keyed credit notes show on the true-up.
- Cost: S2 `credit` never works, and V48 keeps refusing what it can't absorb. 95%

**Recommendation: B.** It gives the client a credit through the same Send to accounts path, keeps the plan schedules non-negative so no cross-domain contract moves, and leaves C-163's pinned behaviour alone. 80%

## Switch

- New switch `billing_credits`, off by default, on the Admin Features page (`lib/features/registry.ts`). With it off, `credit` stays refused 409 as today and V48 keeps refusing. 90%
- Turn-on order: `xero_credit_notes` (read back), then `billing_credits`. `billed_months_choice` can stay off or on independently.

## Migration

- Likely yes, small. `finance_billing_records.billing_type` has no check constraint, so a `credit:` row fits the table, but a credit needs to name the invoiced month and record it credits and its reason. An append-only link table (or two nullable columns) is cleaner than packing it into `notes`. Authored by AI, applied by Luke. 75%
- Check `finance_billing_line_items` for a non-negative amount check before building. Not checked. 60%

## Money questions for Luke (sent 30 Nov with recommended answers)

1. Separate credit note, or a negative line on next month's invoice? Recommended: separate credit note. It names the invoice it corrects, so accounts and the client can match it, and next month's invoice stays clean.
2. If a month nets below zero, does the client still get a document? Recommended: yes, a credit note. Today that month silently writes nothing (C-163), which hides money owed back.
3. Does a credit sit in the month it is raised or the month it corrects? Recommended: raised month, linked to the month it corrects. Invoiced months are closed, and Xero dates credit notes the day they are raised.
4. Does an approved credit release an above-plan hold, or only once keyed in Xero? Recommended: once approved, so both go in one send. Waiting a month for Xero holds the client's invoice for nothing.
5. GST? Recommended: same treatment as the invoice it corrects; the app stays ex-GST and Xero adds GST.
6. Who approves a credit? Recommended: the same finance admin who approves invoices, never a planner, client or AVA.

## Tests needed (option B)

- Pure: credit amount per line and component from a base and candidate schedule (the C-322 $6,100 probes), never negative, cents only.
- `decideBilledMonths`: `credit` refused with the switch off, goes with it on.
- `centsAbovePlan` with an approved credit in billed totals: the held record releases.
- Pack: a credit row in preview, CSV and workbook; `exported_at` stamped.
- DB (scratch Postgres, `BILLED_MONTHS_IT_DATABASE_URL`): publish with `credit` writes the version and the credit record in one transaction, and a refusal writes neither.
- `materialiseFinanceBillingRecord` leaves a credit record alone.

## Under 90%

- 70%: the C1 full-scope gate and approved slice behave with negatives (only matters for option A).
- 50%: where margin reads credits. Needs a pass over the margin readers before build.
- 75%: migration shape.
- 80%: C-405 attribution of a read-back credit note (Xero row by client and month).
- 80%: option B blast radius list is complete. A BLAST-RADIUS search on each file is the first build step.
