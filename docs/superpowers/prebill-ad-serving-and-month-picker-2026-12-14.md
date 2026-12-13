# Prebill: line ad serving moves with media, and Prebill picks its month

Status: discovery, waiting on Luke (three choices below). No build yet.
Asked: Patch Adams review 14 Dec, Q340 ("yes, always") and Q341 ("let prebill pick any month").

## What happens today

- Ticking Prebill on a line (`prebillLineMonths`, `app/mediaplans/_form/manualBilling.ts`) moves the line's media, and its fee when the scope is Media + fee, into the first month of the schedule (`months[0]`). The month is fixed.
- The line's own ad serving (`adServingMonthlyAmounts`) is not touched. It stays spread across the delivery months. That is the gap staff hit on BIC and STRMEA.
- The plan-wide "Ad serving" cost row has its own Prebill box (`costPrebillMonths`), which only moves the month header `adservingTechFees`.
- Overrides are saved per line in `billing_overrides`, media and fee only. The table's component type already allows `adserving`, but `attachOverridesToLineInputs` skips those rows, and every override write or reset recomputes the billing schedule from the plan plus media and fee overrides (`reaffirmLegacySchedulesAfterOverrideChange`). So an ad serving move made only on screen would come back after the next override change on that version.
- When a month has any per-line ad serving, the header ad serving for that month is ignored when month rows are written (`explodeScheduleToMonthRows`), so the header must be re-summed from lines after a move or months left with no line amount fall back to the old header figure.

## Recommended build (about 5/10, one pack, no SQL)

1. Prebill moves the line's ad serving with its media, always, whatever the scope (Q340).
2. The move is saved as a `billing_overrides` row with component `adserving`, reason `prepayment`, the same shape as the media row. `attachOverridesToLineInputs` honours it, so recompute keeps it. Unticking removes it.
3. Month headers re-sum ad serving from the lines after the move, so the totals and saved month rows agree.
4. Prebill gets a month picker (Q341). It defaults to the first billed month, as today.
5. Tests: the prebill helpers, the override attach, and the month-row writer round trip. Brain: finance-billing.md and BLAST-RADIUS row for `billing_overrides`.

Confidence 85% on the build as described. It rises above 90% once choice C is settled, because a month before the plan start changes the schedule's month range, which finance pages, Xero matching and the publish snapshot read.

## Choices for Luke

A. Ad serving on a prebilled line moves to the same month as its media. Recommended: yes (that is how Q340 reads).

B. Unticking Prebill puts the ad serving back where it was. Recommended: yes, same as media and fee today.

C. How far before the plan start Prebill may go. "Any month" taken literally means an open list. Recommended: any plan month, plus up to 3 months before the start, and the month before the start is shown as "Prebill month" on finance pages. A published plan cannot change a month already invoiced (that rule stays).
