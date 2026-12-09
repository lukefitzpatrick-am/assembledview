# One place to create: AV, SharePoint, Teams and OneDrive

Status: APPROVED 9 Dec 2026 8:10pm (Luke: Q230-231 answered, Q232-239 yes to all recommended). Phase 0 (map and link, read only) built 9 Dec 2026. Nothing changed in Microsoft 365.
Date: 9 Dec 2026. Questions: Q230 to Q239 (section 9).
Mocks: `create-and-links-mock.html` and the PNGs in the project folder m365-campaign-setup (Krusty Krab demo data only).

---

## 1. The short version

- Your Microsoft 365 is already in good shape for this. Every client is a Team named "Client name-code" with a site at `/sites/cli-<code>`. Since mid August, most campaigns are a channel in that Team named "Campaign name - MBA", and each has the same 13 numbered folders. AV already assumes the `cli-<code>` site address.
- So the plan is not a rebuild. AV becomes the one place you press Create, and it does the same things people do by hand today: make the channel, make the 13 folders, store the links on the AV record, and later save the plan and MBA into the right folder.
- OneDrive sync already works the right way: each person's shortcut covers the whole client library, so any campaign folder AV makes appears on their PC by itself. Only a new client (or a new person) needs the one-off "Add shortcut" step. Details in section 4.
- New business gets a light pipeline inside AV. A won prospect turns into a client with one press, with no retyping.
- Provisioning runs under a new, separate Entra app with only the permissions it needs. AVA's read-only app stays as it is.

Confidence in the overall approach: 90%. Q230 is answered: your shortcuts already cover the whole client library, so OneDrive needs no change for existing clients.

---

## 2. Today

### 2.1 In AV

| Thing | How it is made today | Link to Microsoft 365 today |
|---|---|---|
| Client | Admin client form (`components/AddClientForm.tsx`). The client code is `clients.mbaidentifier` (new codes are 3 to 8 lower-case letters). | Columns `sharepoint_site_url` and `teams_group_id` exist on `clients` but nothing fills them. `siteUrlForClient` works out `/sites/cli-<code>` from the code. |
| Campaign | Plan create form (`/mediaplans/create`). The MBA number is the client code plus a running number, for example `golf024`. | None. Codex projects have a `teams_channel_id` column that nothing fills. |
| Scope of work | `/scopes-of-work/create`. Being redesigned in the scopes thread (types, templates, AVA drafting, versions). | None. |
| New business | Nothing in AV. Fireflies can tag a meeting as `new_business`, and Codex has a project kind `pitch`, but there is no prospect record. | None. |
| Microsoft 365 code | `/admin/m365-reconciliation` is a read-only page. The old Graph provisioning code was deleted on 3 Nov (it was never used). The audit table `m365_provisioning_log` still exists, empty. AVA reads client sites through the "AssembledView" Entra app with `Sites.Selected` read, granted per site by `grant-ava-sharepoint-read.ps1`. | |

### 2.2 In Microsoft 365 (looked at read-only on 9 Dec)

**Teams and sites**
- 26 client Teams named "Client name-code" (the Teams you are in): BIC-bicau, Golf Australia-golf, Hema-hema, Penfolds-penfold, The Y-they and so on. Each sits on a site at `/sites/cli-<code>`, for example `/sites/cli-golf`. This matches `siteUrlForClient` in AV.
- Two more client Teams have no code in the name yet: Treasury Wine Collective and Humanforce.
- Other Teams: Assembled Media, Agency, Management, Clients (one channel, nothing else), New Business.
- The General channel in each client Team has been renamed to the Team name in Teams (its folder in the library is still called "General").

**Campaigns**
- Each campaign is a standard channel named "Campaign name - MBA", for example "GIG July-August FY27 - golf024". Many have a description like "GIG July/August FY27 | MBA golf024 | status: approved".
- Each campaign folder has the same 13 folders: 01. Brief, 02. Planning & KPIs, 03. Media Briefs, 04. Media Responses, 05. Campaign Presentations, 06. Media Plan Archive, 07. MBA & PO, 08. Confirms & IOs, 09. POPs & Screenshots, 10. Reporting, 11. Campaign Finance, 12. Creative, 13. Advertising Associates.
- Most of these were made in one run on 18 Aug 2026 between 8:13am and 8:22am Sydney time, across every client. That looks like a script or a flow, not people. Later ones were made by hand and are less tidy.
- Each client also has "zz Previous Campaigns" (old financial years) and "zz Legacy (Drive)" (the move from Google Drive).

**Where the tidy pattern breaks** (these are what the "map and link" step has to cope with)
- MBA case is mixed: "BICAU006", "PENFOLD020", "CHALLEN005" next to "golf024" and "hema007".
- Some folders have no MBA: "Just Swing", "STH", "FY27 Partnerships" (Golf), "Vibbies", "Stationary" (BIC), "UK Launch" (Curatif), "Google Ads Grant" (The Y).
- Some MBAs in folder names don't match the AV pattern: "TheY001", "hart019" (next to hartm013 and hartm014).
- legalsuper keeps campaigns two levels down ("Campaigns/02. Campaigns/5. H2 FY27").
- Strength Meals has no campaign channels, only "Folders".

**New business**
- The New Business Team has one channel per prospect (City of Melbourne, Silverchain, The YMCA, Ziwi, Eva, Flinders University and others), with two private channels for NDA work (National Museum of Australia, "NDA - KGM") and "zz New Business Archive". Folders inside are freeform ("Planning", "Old Supersede", attachments).

**Scopes of work**
- I found no scopes of work folder in any client site.

**OneDrive**
- Your screenshot shows one shortcut per client in your OneDrive, named "BIC-bicau - BIC-bicau" and so on. Q230 (answered 9 Dec): opening it shows the whole library: every campaign folder, General, "zz Legacy (Drive)" and "zz Previous Campaigns". So the shortcuts are at the library level, and new campaign folders already reach PCs by themselves.
- Q231 (answered 9 Dec): the 18 Aug channels and folders were made by a one-off script during the move from Google Drive to Teams. AV takes over that job and copies its rules (channel per campaign, "Campaign - MBA", the 13 folders).

---

## 3. The target: one Create, everything linked

### 3.1 How it fits together

```
                         AssembledView (system of record)
   ┌──────────────┬───────────────┬────────────────┬────────────────┐
   │  Prospect    │  Client       │  Campaign      │  Scope of work │
   │  (new)       │  code: krusty │  MBA: krusty012│  SOW-krusty-03 │
   └──────┬───────┴──────┬────────┴───────┬────────┴───────┬────────┘
          │ links stored on each record (m365_links), every create logged
          ▼              ▼                ▼                ▼
   New Business   Team "Krusty Krab-krusty"     channel                folder
   Team: channel   site /sites/cli-krusty   "Patty Launch - krusty012"  "00. Client Admin/
   "Krusty Krab"   General + 00. Client      + 13 numbered folders      Scopes of Work"
   + 6 folders     Admin + zz folders        (from the AV template)
          │              │                       │
          │              └──────── one library shortcut per person ─────┘
          │                        (added once per client)
          ▼                                       ▼
     OneDrive on each PC:  "Krusty Krab-krusty - Krusty Krab-krusty"
                            ├─ General
                            ├─ Patty Launch - krusty012   ← new folders appear by themselves
                            └─ 00. Client Admin
```

Rules that hold everywhere:
- AV creates and links. It never moves, renames or deletes anything that already exists in SharePoint or Teams.
- Every create is written to `m365_provisioning_log` (who, what, when, result), and the link goes on the AV record.
- If Microsoft is slow or says no, the AV record still saves. The links panel shows "Not set up yet" with a Retry button. AV never blocks a plan save on Microsoft.

### 3.2 Campaign (the common case, built first)

One Create screen (see mock, tab "Create a campaign"):
1. **Client.** Pick the client. AV shows its Team and site, and warns if they are not linked yet.
2. **Campaign.** Name, dates, budget (optional). AV reserves the next MBA number, as it does now.
3. **Campaign team.** Pick people, defaulting to you and the people who worked this client's last campaigns. Roles: account lead, planner, buyer, finance (optional labels, not permissions).
4. **What will be made** (a preview, nothing is made until you press Create):
   - the AV campaign (draft plan) with its MBA number
   - a Teams channel "Patty Launch - krusty012" in the client's Team
   - its folder with the 13 numbered folders from the AV folder template
   - the team follows the campaign in AV (campaign following, already built), and anyone not yet in the client's Team is added to it
   - a Codex project for the campaign (optional tick)
5. **Create.** AV saves the campaign first, then makes the channel and folders in the background. The campaign page shows the links panel filling in.

After that:
- **Plan versions and MBA.** When a version is published, AV saves the plan Excel to "06. Media Plan Archive" and the MBA PDF to "07. MBA & PO", with the version number in the file name. It never overwrites a file. A "Save to SharePoint" button covers drafts.
- **Campaign page links panel.** Open folder, Open channel, Open in desktop sync, plus the folder list with a link to each numbered folder (see mock).

What Graph can do here, plainly:
- Make a standard channel: yes (`POST /teams/{id}/channels`, application permission `Channel.Create`). Its folder is made in the Team's library automatically; `GET .../filesFolder` returns it.
- Make the 13 folders inside it: yes, with write access to that site (`Sites.Selected` with the write role, granted per site).
- Add someone to the client Team: yes (`TeamMember.ReadWrite.All`).
- Limits: 1,000 channels per Team, deleted ones included (BIC has about 7 today, so no concern). Channel names can be 50 characters at most and cannot contain `~ # % & * { } + / \ : < > ? | ' " ,`. AV shortens the campaign name and strips those characters; the MBA always stays at the end.

### 3.3 Client

Create screen tab "Create a client" (admins only):
1. Name, client code (3 to 8 lower-case letters, checked against AV and against existing Teams and sites so there is no clash), billing details as today.
2. What will be made: the AV client, a private Team "Krusty Krab-krusty" with site `/sites/cli-krusty`, owners (you plus the client lead), members (the client team), the client folders ("00. Client Admin" with Scopes of Work, Contracts, Rate cards; "zz Previous Campaigns"), and the links stored on the client.
3. One admin step: AV cannot give its own provisioning app write access to the new site without a very broad permission (section 6). So after the Team is made, AV shows one PowerShell line for you to run, and a "Check access" button. New clients are rare, so this is a small cost for a much safer app. (Q236.)
4. Shortcut prompt: AV tells the client team "Add Krusty Krab to your OneDrive" with a link to the library (section 4).

Graph: `POST /teams` with application permission `Team.Create` makes a group-connected Team and its site. App-made Teams must name at least one owner. The newer "create site" API (`Sites.Create.All`, beta since Nov 2025) only makes sites without a Team, so it does not fit the client pattern.

### 3.4 Scope of work

This lines up with the scopes plan (`scopes-of-work-review/02-PLAN-scopes-of-work-revised-2026-12-09.md`), it does not redo it.
- No channel per scope (scopes are client-level paperwork, and a channel each would clutter the Team).
- The scope gets a folder "00. Client Admin/Scopes of Work/SOW-krusty-03 - SEO" in the client's site.
- When a version is sent or signed (scopes pack 2 adds stored PDFs), AV also saves that PDF into this folder. The signed copy the client sends back can be dropped there too, and AV links it.
- Builds after scopes pack 2, because it needs the scope's unique ID and stored PDFs.

### 3.5 New business (a light pipeline in AV)

A prospect record: name, owner, stage, estimated annual value, probability, source (referral, tender, inbound, outbound), next step and its date, NDA tick, notes, lost reason. Stages: Lead, Qualified, Briefed, Pitching, Won, Lost, On hold. A board and a list under a new "New business" page (admins and staff, never clients).

On create, AV makes a channel in the New Business Team named after the prospect (private when NDA is ticked, with only the named people) and six folders: 01. Brief & RFP, 02. Research, 03. Strategy & Planning, 04. Response & Deck, 05. Commercials, 06. Contracts & NDA. Fireflies meetings already tagged "new business" can be linked to the prospect.

When it is won, one "Mark as won" press:
- opens the Create a client screen already filled from the prospect (name, contacts, owner), so nothing is typed twice
- on save, links the pitch folder on the new client record (it stays where it is; nothing is moved)
- offers to copy the final response and contract into the new client's "00. Client Admin"
- renames the prospect channel to "zz Won - Krusty Krab" so it sorts with the archive
- offers "Create first campaign" and "Create scope of work" straight after

Lost prospects get "zz Lost - <name>". Nothing is deleted.

---

## 4. OneDrive sync, plainly

What Microsoft offers:
1. **"Add shortcut to My files".** A person adds a shortcut to a shared library or folder. Everything under it, including folders added later, shows up in their OneDrive and syncs to their PC. Limits: 1,000 shortcuts a person. If their access is removed, the shortcut goes too.
2. **Making shortcuts for people by code.** There is no documented Graph call. The known way posts a "remote item" into each person's OneDrive. Microsoft has not documented it and it can change. Doing it for everyone needs `Files.ReadWrite.All` as an application permission, which reads and writes every person's OneDrive and every site in the tenant.
3. **"Sync libraries automatically" policy** (Group Policy or Intune). Pushes whole libraries to PCs, rolled out over eight hours. Microsoft says not to use it for libraries over 5,000 files or folders. Golf's library alone holds over 17 GB in "zz Previous Campaigns", so this does not fit.

Recommendation (Q234): option 1, done once per client per person, at the library level, which is what your team already does.
- One library shortcut per client covers General, every campaign folder, every new campaign folder AV makes later, and "00. Client Admin". Nobody needs to add anything per campaign.
- AV makes it one click to start: the client links panel and the new-client message have "Add to my OneDrive", which opens the library where the person presses "Add shortcut to My files". AV can show a tick list per person ("added" is ticked by the person; Graph cannot check another person's shortcuts without the broad permission).
- Existing clients need nothing: everyone's shortcuts are already at the library level (Q230). The step only applies to a new client, or a new person joining a client. A short how-to goes in AV Help.
- Option 2 stays on the shelf as a later choice. If you ever want it, it should be a PowerShell script you run as admin once per new starter, not a permission AV holds.

Confidence: 95%. Your screenshot confirms today's shortcuts are library-level, which is exactly what this needs.

---

## 5. Data in AV (SQL authored later, never applied by AI; numbers from the coordinator)

- `m365_links`: one row per link. Record type (prospect, client, campaign, scope), record key (client id, MBA, scope id, prospect id), Team id, channel id, drive id, folder item id, web address, how it was linked (created by AV, linked to an existing one by a person, matched automatically), status (ready, pending, failed, archived), who and when. Archive, never delete.
- `prospects` (+ a stage history table for the audit trail).
- `m365_folder_templates`: the campaign, client and prospect folder lists, editable on an admin page, with who changed them.
- Reuse `m365_provisioning_log` (exists, empty) for every attempt.
- Reuse `clients.sharepoint_site_url` and `clients.teams_group_id` (exist, empty) for the client's own pair.

---

## 6. Permissions, least privilege and safety

### 6.1 The provisioning app (Q236)

A new Entra app, "AssembledView Provisioning", separate from the "AssembledView" app AVA reads with and from the partner-ingest app. Certificate, not a secret. Application permissions, admin consent by you:

| Permission | Why | Phase |
|---|---|---|
| `Team.ReadBasic.All`, `Channel.ReadBasic.All` | Read Teams and channels to map what exists | 0 |
| `Sites.Selected` (write role, granted per site) | Make and read folders, upload plan and MBA files, only in sites you grant | 0 to 2 |
| `Channel.Create` | Make campaign and prospect channels | 1 |
| `TeamMember.ReadWrite.All` | Add campaign team people to a client's Team; private prospect channel members | 1 and 4 |
| `Team.Create` | Make a new client's Team | 3 |

What it does not get, and why:
- `Sites.ReadWrite.All` or `Files.ReadWrite.All`: every site and every OneDrive in the tenant.
- `Sites.FullControl.All`: needed only to grant itself access to a new site. You run that one grant line per new client instead (Q236), with the same script pattern as AVA's.
- `Group.ReadWrite.All`: `Team.Create` and `Channel.Create` replace it.

Grant step for existing sites: a script like `grant-ava-sharepoint-read.ps1`, with role "write" and the new app's id, run once by you over every `cli-*` site and the New Business site. Undo per site is one line.

Alternatives considered:
- **Power Automate flow** called by AV: runs as a person's account, so no new app permissions. But the HTTP trigger needs a premium licence, the logic lives outside the code and tests, and errors are harder to see in AV. Reasonable if you would rather not add an Entra app. Not recommended.
- **AV writes a request, an admin runs a script:** safest, but loses the "one press" goal.

### 6.2 Rules

- **Never move or delete.** Existing clients and folders are matched and linked. AV's only change to existing things is renaming a prospect channel to "zz Won" or "zz Lost" when you press it.
- **Name clashes.** Before any create, AV checks: client code free in AV, no Team, group or site already using `cli-<code>`, no channel with the same name in the Team, MBA not taken. A clash stops the create and offers "Link to the existing one".
- **Clients never see internal folders.** Client Teams stay private with staff only. AV refuses to add anyone outside the Assembled Media domain. If a Team already has guests, the links panel warns. Files for clients go as share links, not Team membership (Q239).
- **Audit.** Every create, link, retry and archive is logged with the person, the time and the result, kept forever, readable by admins (same rule as the audit log).
- **Failures.** One retry button per record. Graph throttling (429) is waited out. A half-made campaign (channel made, folders not) finishes on retry rather than making a second channel.
- **Switch.** The whole feature sits behind one switch on the Admin Features page, off until you smoke it.

---

## 7. Existing clients and campaigns: map and link

Phase 0 runs a read-only match and shows it on the existing `/admin/m365-reconciliation` page:
- Client: Team whose site is `/sites/cli-<code>`. Expect the 26 coded Teams to match; Treasury Wine Collective and Humanforce, and any AV client with no Team, need a person to pick.
- Campaign: channel or folder whose name ends with the MBA, any case. "BICAU006" matches `bicau006`.
- Everything else (no MBA in the name, "TheY001", "hart019", legalsuper's nested folders) is listed with a picker: "Link to campaign", "Not a campaign", or "Leave". A person decides. Nothing is renamed.

---

## 8. Phases and rough sizes

Small is under a day, medium 1 to 3 days, large a week or more. Each phase is an .mbox pack with a run note; SQL is one file you run in the Supabase SQL editor.

| # | Phase | What | Your Microsoft 365 steps | SQL | Size |
|---|---|---|---|---|---|
| 0 | Map and link | `m365_links`, read-only match of all clients and campaigns, picker on the reconciliation page, links panel on client and campaign pages (read only) | Create the Entra app, consent to `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `Sites.Selected`; run the grant script (write) | Yes | Medium to large, about a week |
| 1 | Create a campaign | The single Create screen (campaign tab), channel, 13 folders from the template, campaign team follow + add to Team, retry, log, folder template admin page | Consent to `Channel.Create`, `TeamMember.ReadWrite.All` | Small | Large, 1 to 2 weeks |
| 2 | Documents to folders | Publish saves plan Excel and MBA PDF; Save to SharePoint button | None | No | Medium, 3 to 5 days |
| 3 | Create a client | Client tab, Team and site, client folders, grant line + Check access, OneDrive prompt and Help how-to | Consent to `Team.Create`; run one grant line per new client | Small | Medium, about a week |
| 4 | New business | Prospects, board, channel per prospect, won to client, Fireflies link | None | Yes | Large, 1 to 2 weeks |
| 5 | Scopes | Scope folder and saved PDFs | None | No | Small to medium, after scopes pack 2 |
| Later | | AV tab in each campaign channel, channel archive at campaign end, automatic shortcuts by admin script | Maybe | | |

Your one-off steps before phase 0, in Microsoft 365 admin:
1. Entra admin centre: App registrations, New registration "AssembledView Provisioning", single tenant.
2. Upload a certificate (we give you the PowerShell to make one).
3. API permissions: add the phase 0 application permissions above, then "Grant admin consent".
4. Run the grant script (we give it to you) to give the app write on every `cli-*` site and the New Business site.
5. Add the tenant id, app id and certificate to Vercel (names given in the run note).
6. Nothing for existing shortcuts. For each new client, its team adds the library shortcut once.

---

## 9. Questions for Luke (Q230 to Q239)

Each has a recommended answer. "Yes to all recommended" works.

**Q230.** ANSWERED 9 Dec: the shortcut shows every campaign folder, so shortcuts are library-level and already pick up new folders.

**Q231.** ANSWERED 9 Dec: a one-off script during the move from Google Drive to Teams. AV takes over the job; nothing to switch off.

**Q232.** Campaign setup as in section 3.2: one "Create" button in the top bar on every page (choice of Prospect, Client, Campaign, Scope of work); a campaign stays a Teams channel plus its folder, as today; the 13-folder template is kept exactly and stored in AV as an admin-editable template; the channel and folders are made when the campaign is created in AV (briefs and creative arrive before the plan); new names are "Campaign name - mba" with the MBA in lower case (matching Q115), existing names stay. Is that right?
Recommended: yes to all of it.

**Q233.** What is the "campaign team"?
Recommended: the people you pick on the Create screen (defaulting to you and whoever worked the client's last campaigns). They follow the campaign in AV and are added to the client's Team if not already in it. No private channel per campaign, because private channels get their own separate site and would break the single library shortcut.

**Q234.** OneDrive sync: which approach?
Recommended: one library shortcut per client per person, added once, with a one-click link in AV and a short how-to in Help. New campaign folders then appear on everyone's PC by themselves. No automatic shortcut-making: it needs a permission over every OneDrive in the business and an undocumented Microsoft call.

**Q235.** Should AV save the plan Excel and MBA PDF into the campaign folder automatically when a version is published?
Recommended: yes, into "06. Media Plan Archive" and "07. MBA & PO", with the version number in the file name, never overwriting. Plus a "Save to SharePoint" button for drafts.

**Q236.** How should AV make things in Microsoft 365?
Recommended: a new, separate Entra app "AssembledView Provisioning" with a certificate and only the permissions in section 6.1, added phase by phase (not Power Automate; AVA's read-only app untouched). For each new client you run one PowerShell line that AV shows you, to give the app write access to the new site. The alternative is giving the app full control of every site in the business, which is far riskier for something that happens a few times a year.

**Q237.** What should a new client's Team contain, and where do scopes of work live?
Recommended: General, "00. Client Admin" (with Scopes of Work, Contracts, Rate cards inside) and "zz Previous Campaigns"; private Team, staff only, you plus the client lead as owners. Each scope gets "00. Client Admin/Scopes of Work/<scope id> - <type>" with its sent and signed PDFs. No channel per scope.

**Q238.** New business as in section 3.5: stages Lead, Qualified, Briefed, Pitching, Won, Lost, On hold; each prospect has an owner, estimated annual value, probability, source, next step with a date and an NDA tick; a channel per prospect in the New Business Team (private when NDA) with six folders; when won, the client form opens filled in, the pitch folder stays where it is and is linked, AV offers to copy the final response and contract into "00. Client Admin", and the channel is renamed "zz Won - <name>". Is that right?
Recommended: yes to all of it.

**Q239.** Rules: any staff member can create a campaign or a prospect; only admins can create a client or mark a prospect won; clients are never guests in client Teams (AV warns on any Team with guests; files go to clients as share links or the client dashboard); existing folders are linked automatically where the name ends with an MBA and the rest are listed for a person to link or mark "Not a campaign" (for example "Just Swing", "TheY001", "hart019"); AV renames and moves nothing that exists. Agree?
Recommended: yes to all of it.

---

## 10. Sources (Microsoft, checked 9 Dec 2026)

- Create channel, permissions and filesFolder: https://learn.microsoft.com/en-us/graph/api/channel-post
- Teams limits (1,000 channels per team including deleted; channel name characters): https://learn.microsoft.com/MicrosoftTeams/limits-specifications-teams
- Add shortcuts to shared folders in OneDrive (limits, what happens when access ends): https://support.microsoft.com/en-US/onedrive/add-shortcuts-to-shared-folders-in-onedrive
- Sync libraries automatically policy (eight hours, 5,000 item limit): https://learn.microsoft.com/sharepoint/use-group-policy
- Graph create site API (`Sites.Create.All`, beta, no Team): https://office365itpros.com/2026/01/19/create-site-api-spo/
- Granting `Sites.Selected` on a new group's site needs `Sites.FullControl.All`: https://learn.microsoft.com/en-us/answers/questions/5994380/can-microsoft-graph-auto-grant-sites-selected-acce
- Shortcuts by code are undocumented (remote item post, `Files.ReadWrite.All`): https://www.cloudappie.nl/automate-onedrive-shortcuts-code/
