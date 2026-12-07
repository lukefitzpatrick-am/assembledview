# C-28 (3) — Agency revenue split by billing agency

Status: built (Luke answered Q120 and Q121 as recommended, 7 Dec 2026)
Date: 2026-12-07
Scope: read-only. No app code changed.
Brain: `docs/brain/KNOWN-ISSUES.md` C-28; `lib/finance/sections/investment/agencyEconomics.ts`, `measureCatalog.ts`, `cutGrain.ts`, `cutQuery.ts`; `lib/finance/billingAgency.ts`.

Luke said yes to Q102c (7 Dec 2026): show agency revenue split by billing agency (Advertising Associates vs Assembled Media). Today the Investment cut refuses that: `validateAgencyRevenueGrain` allows revenue, retainer, SOW and margin only by client, month and FY.

## Where each part of revenue lives

| Part | Grain today | Agency known? |
|---|---|---|
| Fee (`fee_cents`) | plan line × month (`schedule_months`, fee component) | Yes, from the line's publisher (`publishers.billingagency`, AA or AM; blank is AM). Same rule as the existing billingAgency cut on media. |
| Fee on campaign-level rows with no line detail (older plans) | campaign × month | No publisher, so no agency. |
| Retainer (`retainer_cents`) | client × month (forecast `client_monthlyretainer`) | No. 3 clients have a retainer, about $19,583 a month in total (live, 7 Dec). |
| SOW / PRIP (`sow_cents`) | client × month, zeros today | No. |
| Ad serving | not in revenue (Q102a no) | n/a |

So fees split cleanly. Retainers, SOW, and fees on rows without line detail need a rule, or the split total would not match the unsplit total.

## Plan once Q120 and Q121 are answered (confidence 85% until then)

1. `agencyEconomics.ts`: add `billingAgency` to the dims revenue may use (`AGENCY_REVENUE_DIMS`), with the client-level parts assigned by the Q120 rule.
2. `cutQuery.ts`: fee revenue grouped by the line's billing agency (reuse `billingAgencyExpr`); retainer and SOW rows carry the Q120 agency; campaign-level fee rows carry the Q121 agency.
3. `margin_pct` by agency is that agency's revenue ÷ that agency's billable. Neutral colours stay (Q102b).
4. Test: the AA + AM rows add up to the unsplit total for the same filters, to the cent.
5. Brain: C-28 (3) FIXED, INVARIANTS line for the assignment rule.
Publisher, channel and other line dims stay blocked for retainer and SOW.

## Questions for Luke

- **Q120.** A client retainer is not tied to any publisher. When revenue is split by billing agency, where should a retainer go? Recommended: all under Assembled Media, since retainers are invoiced by Assembled Media. Other choices: split it by each agency's share of that client's media, or show it on its own "Not by agency" row.
- **Q121.** Fees on lines billed through Advertising Associates: count them as Advertising Associates revenue, and put fees on older plans with no line detail under Assembled Media? Recommended: yes to both.
