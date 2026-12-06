# Discovery: Ava edits a plan from a plain instruction (roadmap 3.3, Tier B)

Status: proposed, waiting on Luke's answers to the three questions below. Read-only discovery; nothing is built.

## The ask

On a plan's create or edit page, a planner types something like:

- "Push social out to the end of August."
- "Make March search $12k."
- "Move $2k from search to social in May."
- "Set the social buy type to CPM at $8.50."

Ava changes the lines on the form. The person checks them and saves. That is Tier B under R1, which Luke approved on 29 Nov. Tier A, drafting a new plan, is already built (R7, the outline card).

## What exists today

- `apply_form_patch` sets plan-level fields such as name, dates and budget, but only fields the page marks as editable. It writes no lines.
- `adjust_line_items` works on radio and OOH only, and only on descriptor fields (network, market, format). It changes no money, dates or quantities. Since AVA11 its apply needs the signed preview from the person's previous message.
- `getLineItems` and `setLineItems` on the page bridge are radio and OOH only, on both pages.
- Both pages already hold every channel's lines in one map, `mediaLineItemsByKey`, and every container hydrates from `initialLineItems`. On create that comes from `emptyLineResume`, which the outline's Fill form already uses. On edit it comes from per-channel state.
- Fees, media and deliverables are worked out by the form through `burstAmounts`. Ava never does that maths.
- Invoiced months are already caught at publish by the billed-months check (keep or credit), so an edit to an invoiced month goes through the same check as a hand edit.

## Proposed design (recommended)

1. **A new tool, `propose_plan_edits` (write tag).** It reads the current lines through an all-channel `getLineItems`, which the widget sends as today but for every switched-on channel. It turns the instruction into structured ops and returns an **edit card** with a before-and-after row for each changed burst, plus the change in total for each line. It saves nothing and changes nothing until pressed.
2. **The ops** (pure, in `lib/ava/lineItems/planEditOps.ts`, all money in integer cents):
   - set a line's or a burst's dates;
   - set the budget of one month's burst;
   - move an amount from one line or month to another, with the total kept the same;
   - extend or shorten a line, adding or dropping whole-month bursts at the same monthly budget;
   - set the buy type, and a rate only when the person gives it.

   Not in the first build: new channels, deleting lines, platform, site or targeting changes, fees, and anything on a published version's invoiced months beyond what publish already checks.
3. **Apply on the person's press**, through one bridge action, `applyPlanEdits`. It is registered by one hook in `app/mediaplans/_form/` that both pages call, so the twin-page rule holds. The hook rewrites the affected lines and re-hydrates their containers, the same way Fill form does. The form recomputes fees and deliverables, and the person presses Save as usual.
4. **Refusals**, shown on the card rather than applied:
   - a line Ava can't find unambiguously (it asks which one);
   - a move that would leave a negative burst;
   - an edit to a line on a channel that is switched off;
   - a card older than 30 minutes, or lines that changed after the card was drawn (the card carries a hash of the lines it read).
5. **Security.** The card is the confirm, which is the L10 "better fix", so this tool needs no preview token. It is never offered in a tainted chat, on an unknown route or on `/tasks` (write tag). It runs only behind a new switch, `ava_plan_edits`, which stays off.

## Twin pages and the plan form merge

This touches both plan pages. The plan form merge (S3 phase 2) is reshaping both pages now, and its range is not yet in the release. The build therefore adds only one hook call to each page and keeps all the logic in `_form/` and `lib/ava/`. It should be built on top of the S3 range (to 8e1fd2a) rather than the old release head, so it does not conflict. I'll confirm the base with the coordinator before building.

## Questions for Luke

1. **May Ava change budgets on lines when you ask it to?** It would always be on a card showing each month before and after, applied only when you press Apply, with the form working out the fees and you still pressing Save.
   - Recommended: yes.
2. **Which pages?**
   - Recommended: both the create and edit pages, through one shared piece of code.
3. **On a plan that is already published, may Ava edit months that are already invoiced?** Publish would still stop and ask you to keep or credit them, as it does for a hand edit.
   - Recommended: no. The card refuses changes to invoiced months, so Ava can't quietly create a credit; you can still make those edits by hand. This needs a read of the billed months on the edit page, which the publish check already does.

## Effort and confidence

- Effort: medium. That is the ops module with tests, the tool, the card, one `_form` hook and one hook call per page.
- Confidence in the design: 85%. It is under 90% because the edit page's per-channel hydration needs a short read on the S3 head to confirm that one hook can drive all channels. Reading it before the build raises this.
