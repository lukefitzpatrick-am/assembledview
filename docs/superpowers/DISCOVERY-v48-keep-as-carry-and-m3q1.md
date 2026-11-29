# V48 keep as a true-up carry, and M3 Q1 override rewrites

Status: DESIGN, not built. Luke accepted V48 A and M3 Q1 A on 29 Nov 2026. Both wait on a scratch Postgres for the database-backed tests (`BILLED_MONTHS_IT_DATABASE_URL`, `DATABASE_URL`) and, for V48, the finance check with Andrew's team (N6).

## V48 A: keep works like the true-up carry

Today (`spliceBilledMonths`, C-322) keep copies the published tip's billing into each changed invoiced month and leaves every other month on the new version, so moved money bills twice or never, and the true-up reads "Matches".

Built as A:

1. Invoiced months keep the tip's billing per line and component, as today.
2. For each line and component, `difference = new version line total − (kept months at the tip's amounts + the new version's other months)`.
3. The difference goes to that line's next open billing months (not invoiced, not locked), as billing overrides with `mode: "manual"`, `reason: "V48 carry from <months>"`, written through the same override path a save uses, so the true-up and the next save see them. A negative difference reduces the next open months down to $0, then the month after; what is left is refused with the months named (no credits until S11).
4. A line with no open month left is refused (409 `BILLED_MONTHS_NO_OPEN_MONTH`), nothing written.
5. Keep is remembered: the overrides are the record, so the next save does not ask again.
6. Fee follows media through `computeBurstAmounts` (never a local split); ad serving rows rewrite from the same compute.

Tests needed: the C-322 probes ($6,100 line out of and into an invoiced month bills exactly $6,100), a partial MBA (C-324), the true-up reading the carry, and the splice read-back on a scratch database.

`billed_months_choice` stays off until this is built, tested and checked with finance.

## M3 Q1 A: override writes rewrite every computed row

Today `replaceBillingOverrideLine` and `resetBillingOverrideLine` rewrite the override component's billing rows and the blob, not the computed rows of other components (C-422). Built as A: after the override rows are written, `restoreBillingScheduleMonthsToComputed` runs for every line and component without an override on the version, from the same `computeCampaignFinancials` the reaffirm uses, inside the same transaction. Needs the M3 golden test on a database (`writeBillingOverrides.m3.golden.test.ts`) to prove a write equals a save. Live exposure 24 Nov 2026: one version.
