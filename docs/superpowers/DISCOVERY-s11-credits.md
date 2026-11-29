# S11 Adjust with a credit (C-321, C-163, S14 Q2)

Status: DISCOVERY, not built. Luke chose option B (a credit as its own finance record) on 29 Nov 2026. The build waits on the finance check with Andrew's team (N6): the money questions below shape it. Written 29 Nov 2026 from `main` at e86a93b.

## The problem in plain words

- A client was invoiced for a month. A new plan version then lowers that month (money moved out, a line cut, a rate drop).
- Today the app has three answers: refuse the publish, "keep" the invoiced month as billed (S2, with the V48 carry once built), or nothing. It has no way to say "we owe the client this back".
- "Adjust with a credit" is shown disabled in the editor and refused on the server (409 `BILLED_MONTHS_CREDIT_UNAVAILABLE`, `lib/finance/billedMonths/choice.ts`). 95%
- The only credit path today is the billing revision underspend "credit" (Q5): a change-log note, no version, nothing in the pack. 90%
- The true-up has a `credit_note` ledger action (`lib/finance/trueUp/service.ts` `recordTrueUpNote`): it records a credit note that accounts already keyed in Xero, against a Xero invoice. It moves no money in the app. 95%
- V48 (`DISCOVERY-v48-keep-as-carry-and-m3q1.md`) refuses a reduction its carry can't absorb in open months, "until S11". S11 is where that remainder goes. 95%
- S14 Q2 A: today an above-plan hold is released only by a finance reason. Once S11 exists, a credit should also release it. 95%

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

## Money questions for finance (N6)

1. A credit as a separate credit note, or as a negative line on the next month's invoice?
2. If a month nets to below zero, does the client still get a document for that month?
3. For margin and month-end reporting, does a credit sit in the month it is raised, or the month it corrects?
4. Does an approved credit release an above-plan hold on the same campaign, or only once it is keyed in Xero?
5. GST: credit at the same GST treatment as the invoice it corrects (ex-GST figures in the app, Xero adds GST)?
6. Who approves a credit: the same finance admin who approves invoices?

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
- 75%: migration shape. 60%: line item amount constraint.
- 80%: option B blast radius list is complete. A BLAST-RADIUS search on each file is the first build step.
