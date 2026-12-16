# AVA learns new publisher layouts by itself — discovery

Status: DISCOVERY, waiting on Luke's answers to Q761-765. Nothing built.
Date: 16 Dec 2026. Asked for by Luke with Q760: "we also need a way to ensure ava learns and matches when we start adding in new plans for the first time so it doesn't require training from me on every single plan".

## What happens today (verified in code, 95%)

1. A file whose headers match a saved set-up (`publisher_profiles`) is read with it. Six set-ups exist after this release: QMS, JCDecaux, SCA, SEN, Cartology, Jolt.
2. A file that matches nothing gets a **proposed set-up** built by plain header matching (`proposePublisherProfile.ts`, no model call). It guesses columns only. It cannot guess the things that decided money on the 16 Dec test files: which cell is the price (QMS package row, Cartology INVESTMENT, Jolt total row), which rows are bonus, or that "media value" is rate card.
3. The person confirms that draft field by field on the Hub, picks the catalogue publisher, and the set-up is saved (`confirm-profile`). AVA chat shows the same field cards.
4. Nothing checks the confirmed set-up against the file's own total before it is saved. A wrong money column can be saved and reused.
5. When a known publisher sends a new layout (QMS golf file: no package rows), the reader blocks. There is no path to "save a second layout for QMS".

So the learning loop exists, but it only learns columns, it learns without a money check, and it cannot learn a second layout for a publisher it already knows.

## Proposal

One loop, the same on the Hub and in AVA chat:

1. **Unknown layout arrives.** AVA (Claude) reads the first 60 rows of each tab and suggests a full set-up: columns, which cell is the line price, which label is the file total, which rows or tabs are bonus, and whether a tab is one campaign or several. Claude only suggests settings; it never writes figures into the plan.
2. **The total check runs on the suggestion before anyone sees it.** The app reads the file with the suggested set-up and compares the sum of lines to the file's own stated total (same 0.5% gate as today). If it fails, AVA tries its next suggestion (up to three). If none passes, the person is asked the one question that would fix it ("Which cell is the price for this campaign?") instead of a field-by-field list.
3. **The person confirms once.** One card: publisher, lines found, money total, file total, "Save this set-up". The draft never loads into a plan before that press.
4. **Saved per publisher and reused.** A publisher can hold more than one layout (QMS large format, QMS golf). The next file is matched to the best layout automatically, and the total check runs every time, so a layout that stops fitting blocks rather than guesses.
5. **Every save is logged** (`publisher_profile_changes`, who and when), so a bad set-up can be found and undone.

## What it cannot learn by itself

Some layouts need the reader to change, not a setting. oOh! (C-783) has two campaigns stacked in one tab, dates split over two header rows, and one price merged across a group of rows. AVA should say plainly "this layout needs a reader change" and log it, not guess. The first build includes those three reader changes so oOh! works, because they are likely to recur with other small-format sellers.

## How the untested Claude step gets tested

The Claude suggestion step has never run against real files. Test plan:

1. **Offline first (here):** run the suggestion step on all 16 files from 16 Dec, with the existing set-ups hidden, and score: did it find the right price cell, the right total, the bonus rows. Pass bar: 14 of 16 files reach the right total without a person, and none passes the total check with the wrong money. Result goes to Luke as a table before any UI ships.
2. **Smoke on Luke's PC:** five steps on `npm run dev` with the Krusty Krab test client: upload a Cartology file with its set-up switched off, see one confirm card with the right total, press Save, upload the second Cartology tab and see it read with no card, then upload a file with a broken total and see it blocked with one question.
3. Model calls go through the existing AVA client and cost about one short call per new layout, not per file.

## Questions for Luke

- **Q761** Should AVA be allowed to suggest the whole set-up (money cells and bonus rows, not just columns) for a new publisher file? Recommended: **yes**, with the total check as the guard and one confirm press.
- **Q762** Who can press "Save this set-up"? Recommended: **admins only** (same as today's Hub confirm). Planners without admin get "Ask an admin to confirm this layout".
- **Q763** Can one publisher hold more than one saved layout (e.g. QMS large format and QMS golf)? Recommended: **yes**, picked automatically per file, total check every time.
- **Q764** When the file has no stated total anywhere, should AVA still be allowed to save a set-up? Recommended: **yes, but flagged**: the confirm card says "This file states no total, check the money by eye" and the person must tick that before saving.
- **Q765** Build order. Recommended: **oOh! reader changes first** (one pack, it unblocks a live publisher), then the self-learning loop with the offline accuracy table, then the PC smoke.

Confidence in the design: 80%. It goes above 90% once the offline run in step 1 shows how often Claude finds the right price cell; that run is the first thing built after the answers.
