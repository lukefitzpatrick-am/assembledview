# UX2: What's new in the Help panel

Status: BUILT 7 Dec 2026 on the recommended picks (W1 A, W2 staff only, W3 dot), pending Luke's confirmation of the picks and of the first four notes' wording. Luke said yes to the section (question 71, 1 Dec).

Source: the 29 Nov usability review ("People don't hear about fixes: eight release notes sat unposted", Patch Q5). Old bugs get reported again, and people keep workarounds after the fix.

## What people see

- At the top of the Help panel (`components/help/Help.tsx`), above the page's own topic: a "What's new" section with the newest notes from the last 30 days, five at most, newest first. Each note is one plain sentence, a date, and an optional "Open" link to the page it is about.
- The Help button gets a small dot while there is a note you haven't opened the panel for. Opening the panel clears it. The dot is a convenience, so it lives in the browser (`localStorage`, wrapped in try/catch). A new browser shows the dot once.
- Staff only. Client routes (`/dashboard/*`, `/knowledge/*`) show no notes, because the notes name internal screens and processes (the rule at the top of `lib/help/topics.ts`).
- The panel still shows only while `in_app_help` is on. No new switch.

## Where the notes come from (W1)

| Option | How | Cost |
|---|---|---|
| **A (recommended)** | A typed list in the repo, `lib/help/whatsNew.ts` (`{ date, text, href? }`). Each release pack adds the notes Luke approved for it. Approving the wording in the project chat is the approval, and applying the pack publishes it. | Smallest. No table, no editor, no migration. Notes ship with the code they describe, so a note never appears before its fix. |
| B | A `release_notes` table and an admin editor on Admin > Reports. | A migration, an editor, a route with its own role check, and a note can go live before its fix is deployed. |

## Questions for Luke

| # | Question | Recommended |
|---|---|---|
| W1 | Where do the notes live? | A: a typed list that ships with each release |
| W2 | Who sees them? | Staff only; clients see none |
| W3 | Show a dot on Help until you have seen the new notes? | Yes, remembered per browser |

## How it's built (after the picks)

- `lib/help/whatsNew.ts`: the list, plus a pure `recentNotes(notes, today)` (last 30 days, five, newest first), with tests.
- `Help.tsx`: the section and the dot, using the existing panel styles. No one-off styles.
- `docs/handbook/06-user-guide.md`: one line saying where to find What's new.
- Each later release: the coordinator collects the release's notes in plain words, Luke approves them in the chat, and the pack that ships the release adds them to the list.

Effort: S, half a day. Confidence 85% that A covers what's needed. It would drop if Luke wants to post notes without a release, which would mean option B.
