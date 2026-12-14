# New business section: plan and questions 360 to 369

Status: approved by Luke 14 Dec 2026 (Q360-369). NB1 built. Changes from this plan, from his answers: stages are Lead, RFP and Pitch, then Won or Lost, with no score (Q364); value is expected total billing, ex GST (Q363); the Teams channel and pitch folders are made in NB1, not a later pack (Q366). NDA prospects get a private channel and no folders (Q381, C-650).
Mocks: `new-business-mocks.html` (clickable) and `nb-1-sidebar.png`, `nb-2-home.png`, `nb-3-opportunities.png`, `nb-4-opportunity.png`. Demo names only.

## 1. What exists today

- **No new business records in AV.** There is no prospect or opportunity table and no New business page.
- **Fireflies** already tags meetings as "new business" (`client_notes`, title rules). They sit in the notes, linked to nothing.
- **Codex** has a project kind "pitch" that nothing uses.
- **Wall screen** has a "New business, coming soon" slide waiting for a pipeline.
- **Microsoft 365**: the New Business Team (`/sites/NewBusiness`) has a channel per prospect (City of Melbourne, Silverchain, The YMCA, Ziwi, Eva, Flinders University and others), two private NDA channels and "zz New Business Archive". AV does not read it yet.
- **Already agreed with you** (9 and 10 Dec):
  - Q238: stages Lead, Qualified, Briefed, Pitching, Won, Lost, On hold. Owner, value, chance, source, next step and date, NDA tick. A channel per prospect with six folders. Won opens the client form filled in and renames the channel "zz Won - name".
  - Q239: any staff member can add one; only admins mark one won.
  - Q326, Q330, Q331: won offers first campaign or scope; pitch files are copied, never moved; existing channels get "Create from this channel".
- What was missing is where it lives in the app, the section home and the list. That is this plan.

Confidence the plan fits what you agreed: 90%.

## 2. The proposal

**Sidebar.** A "New business" section under Home and Knowledge Hub, above Plan, with two entries:
- **New business home**: open count, weighted annual revenue, pitches in the next 30 days, won this financial year, a by-stage table, next steps due (overdue first), new business meetings from Fireflies to link, and New Business Team channels not yet in AV.
- **Opportunities**: a board by stage (drag to move) with a table view, filters Open, Won, Lost, All and Everyone or Mine. One page per opportunity with the stage strip, next step, notes, Teams folders, pitch tasks, meetings and the Mark as won steps.

**Name.** You said "opportunity", so the record is an opportunity. It covers a brand-new prospect and new work from an existing client.

**Build in four packs**, each behind its own switch, which the thread turns on after your smoke:
1. **NB1 records and screens.** Opportunities table and stage history (audit trail), the two pages, the sidebar section, Codex pitch project with starter tasks. No Microsoft 365. Needs one SQL file and one Drizzle number. About 3 days.
2. **NB2 Teams.** Create opportunity makes the channel (private for NDA) and six folders; "Create from this channel" for the channels that exist. Uses the provisioning app you already have. About 2 days.
3. **NB3 Mark as won.** Client form filled in, files copied to 00. Client Admin, channel renamed, first campaign or scope offered. About 2 days.
4. **NB4 Links.** Fireflies meeting suggestions, and the wall screen slide fills in. About 1 day.

## 3. Questions (reply "yes to all recommended" if they all suit)

**Q360.** Call the record an **opportunity**, and the section **New business**?
Recommended: yes.

**Q361.** Put the New business section in the sidebar above Plan, so it reads in the order work happens (win, plan, deliver, bill)?
Recommended: yes. The other choice is at the bottom above Admin.

**Q362.** Should new work from an existing client (for example a new brand or a tender) also be an opportunity, with that client picked?
Recommended: yes. When it is won it goes straight to Create first campaign, with no new client.

**Q363.** What is "value"? It is a money question, so it is yours.
Recommended: estimated **annual agency revenue**, ex GST, plus an optional media spend figure for context. Weighted revenue on the home page uses revenue times chance.

**Q364.** Chance of winning: set by stage (Lead 10%, Qualified 30%, Briefed 45%, Pitching 60%), and the owner can override it on one opportunity?
Recommended: yes. On hold is left out of the weighted total.

**Q365.** Make a Codex pitch project with each opportunity, with starter tasks: conflict check, bid or no-bid, pricing approved, deck rehearsal, win or loss review?
Recommended: yes. Tasks can be ticked off or deleted like any Codex task.

**Q366.** Build NB1 first without Microsoft 365, so the team can start using the pipeline straight away, then NB2 to NB4?
Recommended: yes.

**Q367.** Opportunities board by default, with a table view one press away?
Recommended: yes. The table has CSV download.

**Q368.** Fireflies meetings tagged new business: AV suggests the opportunity by name, and a person confirms the link?
Recommended: yes. AV never links one by itself.

**Q369.** Wall screen new business slide: show open count by stage and recent wins, with no dollar amounts (the screen never shows money) and no names of NDA opportunities?
Recommended: yes.
