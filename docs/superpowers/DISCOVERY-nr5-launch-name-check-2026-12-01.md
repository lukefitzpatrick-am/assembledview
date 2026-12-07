# Discovery: name check at launch (naming decision D5)

Status: approved by Luke 7 Dec (questions 91 to 94: trafficking page, no email, warn not block, start with step 1). Phase 1 built (NR5); phase 2 built (NR6: a Check column on each workbook tab, `lib/naming/nameChecks.ts`); phase 3 not started. Confidence 85% on the plan as a whole; 95% that phase 1 reuses existing code.

## Goal

Two days after a line starts, the planner sees on their own plan any platform delivery that carries the plan's number but did not land on a line. Each item gets a one-click fix. Today the same information is only on the admin Unmapped list, across every client.

Luke approved the direction on 1 Dec (question 68, option A): the check appears on the plan page, and TikTok, Reddit, LinkedIn and Pinterest get their own naming templates. He approves this plan before anything is built.

## What already exists

- **The admin Unmapped list** (`lib/pacing/admin/unmappedDelivery.ts`, `GET /api/admin/unmapped-delivery`, behind the switch `unmapped_delivery`).
  - It shows 30 days of warehouse delivery that is on no published line, for every channel.
  - Each row has a suggested fix: relabel, match, add a line, or rename. A supplier note is due after 3 days.
  - The suggestions now use the shared line id rule (NR2, C-459), and the Meta and similar views will find the id anywhere in the name once NR4 is applied (C-480).
- **The relabel flow** (Pacing > Relabels, `delivery_relabels`, `LINE_ITEM_LABEL_MAP`) already applies a "move to line" fix.
- **The plan trafficking page** (`/mediaplans/mba/[mba]/trafficking`) is staff only and is where the naming workbook is downloaded.
- **The naming workbook** (`lib/naming`) has a Social tab that is always shaped for Meta.

## Plan

### Phase 1: "Delivery not on a line" on the plan (smallest useful step)

- **Where it appears:** a panel on the plan's trafficking page.
  - It lists unmatched delivery from the last 30 days whose name or campaign name carries this plan's number, using `mbaTokensInText`, the same rule as the admin list.
  - It shows only lines that started at least 2 days ago.
- **Each item shows:**
  - platform;
  - name;
  - spend and impressions;
  - first day seen;
  - the suggested fix as one button. "Move to line" opens the existing relabel apply for that entity. "Add line" and "Rename" link to the plan editor and to the copy-ready name.
- **Data:** a new read route scoped to one plan number. It reuses `getUnmappedDelivery` with a filter by plan number.
  - Staff only, with its own tenant check (CLAUDE.md). A client never sees it.
- **Switch:** none new. It reuses `unmapped_delivery`.
- **Tests:**
  - the filter by plan number, including a client code with digits and a shared code;
  - the 2-day rule;
  - the route's role check.
- **Not in phase 1:**
  - email or digest alerts. The pacing digest already lists unmatched delivery.
  - a badge on the plan list.

### Phase 2: workbook checks

- **On the Input sheet,** before download, the checks are:
  - every pacing-grain name carries its own line id, as its own segment;
  - the id belongs to this plan;
  - the name fits the platform's length limit.
- **On a failure:** the workbook still downloads, with a red note on the row. The app does not block the download.
- **Needs:** each platform's current name length limit, verified at build time. It is not checked anywhere today (C-484).

### Phase 3: a naming template per social platform

- **TikTok, Reddit and Pinterest** get their own tab, the same shape as the Meta ad set: campaign name, geo, targeting, then the id last. Platform codes and objectives come from each platform.
- **LinkedIn** gets a tab too. It has no pacing view, so its delivery does not reach the app until one is built (C-481, a separate piece of work).
- **Choosing the tab:** a social line goes to a tab by its platform field. A line with no platform keeps the Meta tab, as today.

## Questions for Luke (plain words, recommended answer first)

1. Where should the check sit: on the plan's trafficking page, or on the main plan page? Recommended: the trafficking page. It is staff only, and it is already where names are made.
2. Should planners also get a weekly email listing their plans' unmatched delivery? Recommended: not now. Start with the page, and add email later if it is missed.
3. Should a workbook row with a naming problem block the download? Recommended: no, warn on the row.

## Order and size

- **Phase 1:** about 4 commits (route and filter, panel, tests, brain). It needs Luke's smoke of the panel.
- **Phase 2:** about 3 commits.
- **Phase 3:** about 3 commits per platform family.

Each phase ends with an independent review and a pack. No database migration is expected for phases 1 to 3.

## Risks

- The panel is only as good as the warehouse match. The best results come after the NR2 and NR4 SQL are applied (both are authored, not yet run).
- Shared client codes (Buxton, Golf, PGA, Penfolds) mean a plan number can belong to sibling clients. The filter uses the full plan number, never the client code alone, so this is safe.
