# Follow a campaign: discovery and plan

Status: built. Luke accepted every recommendation (Q130 to Q140, 8 Dec 2026). Phase 1 and phase 2 are in pack F1; nothing is live until 0138 and 0139 run.
Date: 8 Dec 2026. Base: release branch 1fcb25d.

## The ask

Luke, 8 Dec 2026: "can we add an ability for a user to 'tag' themselves to a campaign so it is shown as priority for them across the app and is followed for changes that are being made in the updates and codex section".

Reading: a staff member follows a campaign (a media plan, by MBA number). Followed campaigns rank first for that person. Changes to a followed campaign reach them in the Tasks bell and the daily email digest (the app's only "updates" area today).

## What exists (checked in code)

- No link between a person and a campaign. `media_plan_versions` records `published_by` only; there is no planner or owner field.
- Codex already has task followers (`task_followers`, B41) and notifications (`codex_notifications`: the bell on Tasks pages, a daily 8:30am Melbourne email digest, quiet hours). Every notification row hangs off a task (`task_id`). A campaign change has no task, so phase 2 needs one nullable `mba_number` column on `codex_notifications` plus new kinds.
- Codex projects of kind `campaign` carry one `mba_number`; tasks and Fireflies notes carry `mba_number`. So "Codex activity on a campaign" is findable by MBA.
- Codex code outside `/tasks` is read only and admins only (lint boundary). Follows therefore live outside `lib/codex` (`lib/campaignFollows`), so the plan page can write them.
- Roles are only `admin` (all staff) and `client`. "Staff only" means `requireRole(["admin"])`.

## Phase 1: built (pack F1, no switch)

- Table `campaign_follows` (SQL 0138, Drizzle 0042): MBA number, login email, when. Unfollow deletes the row (Q137).
- `lib/campaignFollows/store.server.ts`: `listFollowedMbas(email)` is the one read AVA, pacing and Tasks call to rank or filter. Also `listCampaignFollowers(mba)` and `setCampaignFollow`.
- Routes, staff only: `GET /api/mediaplans/follows`; `GET`, `PUT`, `DELETE /api/mediaplans/mba/[mba]/follow`.
- Follow button (star) in the plan edit page header. Star column on Campaigns (`/mediaplans`); followed campaigns list first, then newest.
- Before 0138 runs: the button does not show, the list shows nothing followed, the follow route answers 503. So it ships with no switch and is safe to merge before the SQL.

## Phase 2: built

1. 0139: `codex_notifications.mba_number` and `version_number` (nullable). The Drizzle mirror waits until it is applied (C-540).
2. A plan save tells the campaign's followers: "Mia Tran published version 12 of Spring sale" (or saved). Written right after the save commits, never failing it (Q135). Not the person who saved.
3. Codex: a task added to a followed campaign, and a task on it completed, reach its followers. Comments do not (Q136). Private project rules hold.
4. The bell links plan notices to the plan. The daily email gives each campaign its own heading.
5. My Work, Following, also lists tasks on campaigns you follow (Q132).
6. Pacing and AVA read `listFollowedMbas`. Pacing screens are being redesigned in another thread, so nothing on them changed. AVA's My day list is the AVA thread's to change.

All of it sits behind the Codex bell switch (`codex_notifications`), like every task notice today.

## Questions for Luke (all accepted as recommended, 8 Dec 2026)

130. Who can follow a campaign? Rec: staff only. Clients cannot follow and never see who follows.
131. Where do you tag yourself? Rec: a Follow button on the plan's edit page and a star on the Campaigns list. (Built.)
132. Where should followed campaigns show first? Rec: Campaigns list (built), then Pacing, AVA's My day list of upcoming starts, and Tasks My Work. Not client dashboards, which clients see.
133. Which changes should reach you? Rec: a new plan version saved, a version published, and a Codex task added to or completed on the campaign. Not autosaved drafts, and not daily delivery or pacing moves.
134. Where do they show? Rec: the bell on the Tasks pages and the daily 8:30am email, like task notices today. Teams later, with the rest of Codex.
135. How soon? Rec: straight after the save, never slowing or blocking it. The daily email then rolls them up.
136. Should following a campaign also follow every task on it (every comment)? Rec: no. Only task added and task completed, so the bell stays useful.
137. When someone unfollows, delete their row or keep it as history? Rec: delete. It is a personal setting, not a business record (the archive rule is for live records like plans).
138. Can you tag a colleague, not just yourself? Rec: not now. Yourself only.
139. Should staff see who else follows a campaign on its plan page? Rec: yes, names beside the button. Clients never.
140. Should the person who creates or publishes a plan follow it automatically? Rec: no for the first build; look again after a month of use.

## Shared files touched (phase 1)

`app/mediaplans/page.tsx` (star column, sort), `app/mediaplans/mba/[mba_number]/edit/page.tsx` (one import, one line), `db/schema/index.ts` (one export), `db/drizzle/meta/_journal.json` (one entry). Brain: MAP, modules/media-plans, DATA-MODEL, INVARIANTS, API-DYNAMIC-ROUTE-GATES, db/README.

Confidence: 92% on phase 1 meeting the ask's "tag yourself" and "priority" parts. Phase 2 confidence rises once Q133 to Q136 are answered.
