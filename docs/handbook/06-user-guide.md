# 06 Using AssembledView

How to do each job in the app, step by step. Written for planners, finance, account managers and clients.

The in-app Help panel (top bar, when the `in_app_help` switch is on) shows the short form of each section below for the page you are on. Its content lives in `lib/help/topics.ts`. Change this page and that file together.

## Getting around

- **Sidebar.** Grouped as Plan, Deliver, Finance and Admin. Dashboards and the Knowledge Hub sit at the top.
- **Search.** Press Ctrl K (or the Search pill in the top bar) to jump to a campaign, client, publisher or page. Type `?` in an empty search box for keyboard shortcuts.
- **Help.** The Help button in the top bar opens a panel for the page you are on: what it is for, the steps, and things to know. Steps that point at part of the page have a Show me link that takes you there. Staff see What's new at the top: changes from the last 30 days, and a dot on Help until you have opened it.
- **? tips.** A small `?` beside a figure or control explains it. Click it, or tab to it and press Enter. Press Escape to close it.
- **Colour mode.** Light or Black, top right.
- **Ask AVA.** Admins have AVA in the bottom right corner. It can read campaigns, pacing and finance, and fill plan forms for you to check.

## Who sees what

- **Staff (admin)** see every section.
- **Clients** see their own dashboards, their creative and the Knowledge Hub. Nothing else is reachable.
- **View as client.** When it is switched on, an admin can see the app exactly as a client does, read only. A banner shows while you are viewing.

## Plan a campaign

Campaigns (`/mediaplans`) lists every media plan, newest first. Live and Completed come from the campaign dates.

### Create

Open **Create Campaign**. The plan builds in four steps. The rail on the left jumps between them and keeps a running summary.

1. **Campaign setup.** Pick the client, then name the campaign and set start date, end date and total budget. Picking the client loads its fee percentages from the client record.
2. **Channel allocation.** Turn on each channel you are buying. In each channel, add a line per placement and its bursts (dates, budget, buy type).
3. **MBA & billing.** Check the billing schedule month by month and the KPIs. Exclude a channel from the MBA here if it is not approved yet.
4. **Review & files.** Check the totals, then publish.

With tracking type per line switched on, each line card has a **Tracking** control: Tracked (platform or ad server data), Supplier reported (the supplier's own file), Assumed (even spend from the plan) or Not tracked. It starts on the line's default, marked (default). Change it only when the line's data differs from that.

The bar at the bottom shows Budget, Allocated and Unallocated. Unallocated turns amber when the lines add up to more than the budget.

**Files** gives draft downloads before you publish: draft MBA, draft Media Plan and, for Advertising Associates clients, the draft AA plan. Drafts are watermarked DRAFT and are not for the client.

### Publish

Publishing creates a numbered version. That version is what clients, billing, pacing and every report read. Nothing before it is visible to them. **Publish & download all** (on the Publish menu) publishes and downloads the MBA, media plan and naming in one zip.

If a publish is refused, the message says why and what to change.

### Edit

Open a campaign from the list. You are editing a working copy.

- **Save draft** keeps your changes without changing the published version.
- **Publish** creates the next version.
- If someone else has the plan open, a banner names them. If they publish first, your publish is refused so you do not overwrite them. Reload and reapply your change.
- **Creative** and **Trafficking** for the campaign are linked from the rail.

### Load a publisher schedule

Upload a publisher's schedule spreadsheet (Plan, Schedule ingest, or ask AVA on the plan). The app reads it into a **Parse review**:

1. Work down each row: accept, change or drop what was read.
2. Confirm to load the accepted rows into the plan form.
3. Review the plan and publish as usual.

### Trafficking

Trafficking builds the platform names from the published plan lines. The names carry the plan code that pacing uses to match delivery back to each line. Rename here, not in the ad platform.

## Finance month

Finance has four parts in the sidebar: **Month-end** (where Finance opens: the board, Periods and Finance owners), **Bill**, **Pay** and **Report**. Each part has one row of tabs. Finance works on a month and scope set in the bar at the top of every section. Set it once. If you are a client finance owner, it starts on **Mine** (your clients); press **All clients** to see everyone. Money is ex GST unless a page says otherwise. Owed shows Xero amounts, which include GST.

Work the month in this order.

1. **To bill** (Bill). Each client card shows what to invoice this month from the published plans' billing schedules. If an amount is wrong, fix the plan (republish or a billing revision), not the invoice.
2. **Approve.** Approve each row that is right. **Approve ready** approves every row with no blocker, after you confirm the count and total.
3. **Send to accounts** sends the approved month to the accounts team as a pack. **Send clearance** emails the check of Xero drafts against what the app expects.
4. **In Xero.** Each Xero draft sits beside the approved amount. Match the pair, adopt the Xero figure, or mark the difference disputed. The nightly sync matches most invoices on its own.
5. **Owed.** The debtors ledger from Xero, by age.

Other sections:

- **Billing partner** (Bill). Advertising Associates packs for the month.
- **Pay.** Supplier invoices, accruals, client-pays lines and fixed cost margin.
- **Report.** **Spend and margin** (was Investment), **Forecasting** (booked against targets) and **Checks**.
- **Checks** (Report): **True-up**, **Invoiced vs expected** and **Plan reconciliation**. Checks of the app's figures against Xero and against the billing schedule.
- **True-up.** Every published plan's invoices against its billing schedule. Only invoices approved and sent in Xero count. A gap under $1 counts as a match. Open a row to fix the schedule or explain the difference.

For invoices to match their plan, put the MBA in the Xero Reference: see [Xero reference convention](./xero-reference-convention.md).

## Pacing

Pacing shows delivery against plan for live campaigns, to yesterday.

One bar runs along the top: **Clients** first, then **Channel**, search, the day, the view (**Today**, **All lines**, **By channel**, **Campaigns**), **Mine** or **All**, and **More** (Data issues and Relabels for Admin, AVA's commentary and scenario, and How we calculate). Your filters stay as you move between views.

1. **Today** is the home page. Six counter cards along the top (all that need action, behind, over pacing, KPI off target, no delivery yet, on target) are the status filter: press one to see only those, press it again or **Show all that need action** to go back. **Your campaigns**, under the cards, lists every live campaign in view with its state (to fix, to watch, on target, actioned, or not paced yet), lines and spent of booked; click a name for its campaign overview. **On target** lists the live lines that need nothing, so you can see what is going well. **See all your campaigns** opens the Campaigns view, with every campaign whatever its state. Below them, the lines that need action are grouped by channel, in the order Search, Social, Programmatic, Direct digital, then Ad serving, one table per channel. In each table the lines to fix (behind, over pacing, no delivery) come first, most money at stake first, then those to watch this week (ahead, or a KPI off target), marked **Watch this week**. Each row shows the line, its status and money at stake, the pacing bar, spent of booked, KPIs, and **What to do**. The **…** button beside the suggestion has **Open line**, **Plan a scenario** and **Mark as actioned**.
2. **Click any line** on Today or By channel to open its **campaign overview**: spent of booked, against expected, where the campaign finishes at its current pace, lines to fix and KPIs on target, a chart of the campaign against plan, what to do in order, and every line with the one you clicked outlined. **Back** returns to where you were. It always shows the whole campaign, so the client, channel, status and search filters are greyed out there (the day still applies), as they are on **Open line**.
3. **By channel** shows one table per channel, stacked in the same order: Search, Social, Programmatic, Direct digital, Ad serving. Each header says how many lines, **All on track** or how many to fix, and spent of booked. Lines that need action come first and are tinted. The chips at the top jump to a channel; **Only lines that need action** trims every table at once.
4. **All lines** shows every line grouped by campaign, with a pacing bar, KPIs against target, the last 14 days as a small line (on a wide screen; not on fixed cost, estimated or direct lines) and the daily budget needed to finish. Expand a line to see its platform campaigns and ad sets or ad groups. **Open line** shows that line over its whole flight: delivered against plan (solid green is delivered, dashed is the plan, dashed amber is where it finishes at its current pace), each day against plan, KPIs and the platform breakdown. **Show as table** gives the same figures as a table.

**Mine** (on Today, All lines, By channel and Campaigns) shows the campaigns for your clients: the ones you follow or own (you own a campaign when you are its client's finance owner, or published its plan), plus every other published campaign of those clients. Pacing always opens on Mine. **All** shows everyone's for the rest of your visit; the next visit opens on Mine again. If you follow or own no campaign, Pacing shows all and says so. **Mark as actioned** on a Today line moves it to the Actioned list for 3 working days with your name; anyone can Undo. If it still needs action after that, it comes back.
5. **Campaigns** shows every live campaign at a glance, Mine or All (it was Portfolio).
6. **Data issues** (Admin, under More) holds delivery that reaches no line: unmatched delivery and search orphans. It is no longer on Today.

Status: **behind** is under 90% of expected delivery, **on track** is 90% to 110%, **ahead** is over 110%, **over pacing** is 115% and above. Every status shows an icon and a word as well as a colour. **Money at stake** is where the line finishes if it keeps its share of expected, minus what was booked.

A line with no delivery may not be matched to the plan yet. **Relabels** (Admin) attaches unmatched delivery to a plan line: pick a client or MBA on Match, preview, check the lines it moves, then apply. A relabel can be reverted. **Unmapped** lists recent delivery that matches no published line. Each row says what to do and, where it can, which line to relabel to. Where an old line id could belong to a line that already has this delivery, the row says **Check on Match** and links to the Match tab, which spots double counting. Each unmatched campaign or line also becomes a Data quality item for the plan owner, or for Luke when no plan is named.

## Client dashboards

What a client sees for each campaign:

- **Where we are:** spend to date against plan, as ahead, on track or behind.
- **Delivery by channel:** day by day against plan. A chart that says "Awaiting first report" fills in after the platform's first daily file.
- **Creative** and, where set up, **Web & search**.

Planned figures come from the published plan. Delivery comes from the ad platforms and runs to yesterday.

## Tasks (Codex)

Tasks (`/tasks`) holds the team's tasks, projects, meeting follow-ups, and each client's notes, decisions and thread. The first time you open it, a four-step tour shows the basics (when switched on). Skip it any time; it does not come back on that browser.

1. **Quick add.** Type the task with @name for who, #client and the word due with a day (for example due friday), then press Enter. New task opens the full form.
2. **Filters.** Start with your own tasks, then narrow by client, MBA, status or due date. Filtered to one client or MBA, you also see its notes, decisions and thread.
3. **Tabs.** Inbox holds meeting follow-ups and AVA's proposals; nothing becomes a task until you accept it. Projects groups tasks on a board: drag a card to change its status.
4. **Bell and search.** The bell shows what changed for you, and the sidebar shows your unread count beside Tasks. Search finds tasks, notes, decisions, clients and plans.

Good to know:

- Notes keep every version. Decisions can't be edited: a new decision supersedes the old one, and both stay listed.
- Follow a client's thread to get its Monday brief at 08:30.
- The 08:30 email digest lists your unread items. It is on for everyone; turn it off in the bell.
- On a task, **Ask AVA for a draft** writes an update, summary or recommendation that only you see. Post it as your comment, edited or not, or discard it. AVA can't read a task that came from an internal meeting.

Outside Tasks, pages link into it to make changes.

## Clients, publishers and scopes

- **Clients.** Contacts, fee percentages, platform accounts and the dashboard. Fee percentages load into every new plan for the client. With fee rates from a date switched on, Fee rate changes on the client sets a new rate from a date: a plan takes each fee at its start date (the latest change on or before it, else the Fees box). Plans that started earlier keep their rate when saved again, and published versions never change. A date before today shows a warning: plans that start on or after it, including running ones, take the new rate the next time they are saved. Delete asks first.
- **Publishers.** Records, schedule parsing profiles and material specs.
- **Scopes of work.** Create, edit and download scopes with their cost and billing schedule.

## Admin

- **Features.** Turns features on and off. Each switch says what it does and what must be true first. Turn one on at a time and check the page it changes.
- **Users.** Add and manage people and their access.
- **Data quality** (`/data-quality`). It opens on Sources: each delivery source, whether it synced, 14 days of rows, and the names that match no plan line, grouped by client, or by the Google Ads account name. **Link to plan line** beside a name opens a short form: pick the client, then the plan, then one of that plan's lines for the same media type (each list is searchable). It starts on the suggested plan and line when there is one. Each line shows its publisher, market and buy type, with its targeting underneath. A Google Ads or Meta link moves only that ad group or ad set, even when another campaign has one with the same name. A CM360 link moves every placement with that name, so Check warns you when the name is in more than one campaign. Press **Check** to see the days and spend that move, then **Link**. All of that name's delivery moves, and later days follow it. **More options** opens the full relabel page for a date range. The Google Ads, Meta, CM360 and DV360 panels end with a **Rename sheet**: the linked names whose platform name doesn't end with its plan line id, the new names, and a file to import into that platform (Google Ads bulk upload, Meta Ads Manager import, the CM360 campaign spreadsheet, one per campaign, or a DV360 structured data file). Try one row first. Once renamed, the name carries the id and pacing matches it with no relabel. Nothing is sent to a platform from the app. **Started but still Planned** (also a note at the top of both home screens) lists published plans that have started but are still marked Planned, so they get no pacing, spend or delivery; open the plan and set it to Booked or Approved and publish if it is running. The plan problems list below is hidden for now (switch "Data quality: plan problems list", off). With it on, the Queue tab (`/data-quality/queue`) lists data problems the app's checks find every morning: a published plan line with no publisher, burst dates outside the plan or out of order, overlapping bursts, a package with no quantity, and relabel drift. Each item names the plan, the line and the rule, links to the fix, and goes to the plan owner: the client's finance owner, else whoever last published the plan. Test and internal clients are left out. The page opens on your own items (Mine), overdue first. Filter by owner, rule or client, or tick Overdue only (open more than 3 days). Resolve asks you to confirm, then marks an item done; a problem still there comes back the next morning. Dismiss needs a reason and stops it coming back for good. The pacing digest shows how many items are overdue, by owner. Publish problems are listed whether or not publish refuses them yet. Clients never see this page.
- **Connected clients** (`/data-quality/clients`, a tab beside Sources). For each data source, Fivetran or an emailed partner file, it lists the clients, plans and ad accounts coming through in the last 30 days, the last day in, rows and spend. Up to date means rows are in for yesterday. Under each source, **Live, nothing coming through** lists clients with a live plan line on that source and no data from it: check the account is connected in Fivetran, or that the partner is still emailing the report. **Not matched to a plan** is data arriving that matches no published line; link it on Sources. Press **Assign client** on that row to say which client the account belongs to: it is saved to the client's Platform accounts (the same list as the client page), so the account shows under that client from then on, and that client's "Live, nothing coming through" entry says its data is arriving but not linked to a plan line yet. **Change** or **Remove client** fixes a wrong pick. **Account** shows the ad account name with its id beside it, for every source that has one; DV360 and CM360 show the advertiser name. Channel Factory and Vistar show **Partner file** (each is one partner file, so the partner is the account), CM360 rows loaded by hand have no advertiser in the manual file, and Taboola carries no account. Type in **Find a client** to filter by client name or plan number.

## Getting help

- The Help panel on each page.
- The [Knowledge Hub](/knowledge): guides, glossary, formulas, calculators and a UTM builder.
- Support: hello@assembledmedia.com.au.
