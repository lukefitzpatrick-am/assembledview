/**
 * In-app help (switch `in_app_help`). One topic per route pattern from
 * `lib/nav/routeManifest.ts`; a page with no topic of its own uses its
 * nearest parent's. Inline tips are keyed by id so a typo is a type error.
 *
 * The long-form guide is docs/handbook/06-user-guide.md. Change both together.
 * Client-facing routes (/dashboard/*, /knowledge/*) are written for clients:
 * no internal process, names or figures.
 */
import { matchRoute } from "@/lib/nav/routeManifest"

type HelpStep = {
  text: string
  /** Element id on the page; the panel offers "Show me" and scrolls to it. */
  anchor?: string
}

export type HelpTopic = {
  title: string
  summary: string
  steps?: readonly HelpStep[]
  tips?: readonly string[]
  links?: readonly { label: string; href: string }[]
}

const GLOSSARY = { label: "Glossary", href: "/knowledge/definitions" }

const PLAN_STEPS: readonly HelpStep[] = [
  {
    text: "Campaign setup: pick the client, name the campaign, set start and end dates and the total budget.",
    anchor: "campaign-setup",
  },
  {
    text: "Channel allocation: turn on each channel you are buying, then add a line per placement with its bursts (dates, budget, buy type).",
    anchor: "channel-allocation",
  },
  {
    text: "MBA & billing: check the billing schedule month by month. Exclude a channel from the MBA here if it is not approved yet.",
    anchor: "mba-billing",
  },
  {
    text: "Review & files: check the totals, then publish. Publishing creates the version clients, billing and pacing read.",
    anchor: "review-export",
  },
]

export const HELP_TOPICS: Readonly<Record<string, HelpTopic>> = {
  "/data-quality/sources": {
    title: "Data quality sources",
    summary:
      "Every delivery source (Google Ads, Meta, Channel Factory and the rest): whether it synced today, 14 days of rows, how much matches a plan line, and the names that match none.",
    steps: [
      { text: "Read the grid by row. Yesterday's square says missing, late, partial, synced with nothing running, or not due yet." },
      { text: "Choose a source to see its unmatched names, grouped by client. Open a group, then Relabel a name to its plan line, or mark it Not ours." },
    ],
    tips: [
      "A source with no new rows is not missing if it synced and nothing is running. Missing means a live plan line expected data and the source did not sync.",
      "Past relabels and undo opens the relabel log.",
    ],
  },
  "/data-quality/clients": {
    title: "Connected clients",
    summary:
      "Which clients and accounts are coming through each data source (Fivetran or emailed partner files) in the last 30 days, and clients with a live plan line on a source but no data from it.",
    steps: [
      { text: "Find a client by name or plan number. Each source lists its clients, plans, accounts, the last day in, rows and spend." },
      { text: "On a Not matched to a plan row, press Assign client and pick the client the account belongs to. It is saved to the client's Platform accounts, so that account shows under the client from then on. Change or Remove client fixes a wrong pick." },
      { text: "Read Live, nothing coming through under a source: a live plan line expects data there and none has arrived. Check the account is connected in Fivetran, or that the partner is still emailing the report." },
    ],
    tips: [
      "Not matched to a plan means data is arriving from that account but matches no published plan line. Link it on Sources.",
      "Up to date means rows in for yesterday (the last weekday for Vistar).",
      "Account shows the ad account name with its id beside it (DV360 and CM360 show the advertiser name). Channel Factory and Vistar show Partner file: each is one partner file. CM360 rows loaded by hand have no advertiser, and Taboola carries no account.",
    ],
  },
  "/data-quality/queue": {
    title: "Data quality queue",
    summary:
      "Data problems the app's checks found, each with the plan, the line, the rule broken and a link to the fix. Each item goes to the plan owner: the client's finance owner, else whoever last published the plan.",
    steps: [
      { text: "Pick an owner, rule or client to narrow the list. Tick Overdue only to see items open more than 3 days." },
      { text: "Open the fix link, fix the problem in the plan or relabel, then come back." },
      { text: "Resolve marks it done. Dismiss needs a reason and stops the item coming back." },
    ],
    tips: [
      "The checks run every morning. A problem they no longer find is resolved by itself, and one you resolved that is still there comes back.",
      "Delivery on no plan line goes to the plan the suggestion names, else to Luke. When the warehouse cannot be read, those items stay as they are until the next run.",
    ],
  },
  "/mediaplans": {
    title: "Campaigns",
    summary: "Every media plan, newest first. Live and Completed come from the campaign dates.",
    steps: [
      { text: "Search or filter to find a campaign, then open it to edit." },
      { text: "Use Create Campaign to start a new plan." },
    ],
    tips: ["A plan only reaches billing, pacing and client dashboards once a version is published."],
  },
  "/mediaplans/create": {
    title: "Create a campaign",
    summary: "Build a plan in four steps. The rail on the left jumps between them and keeps a running budget summary.",
    steps: PLAN_STEPS,
    tips: [
      "Draft downloads are watermarked DRAFT and are not for the client.",
      "Until you publish, your work is saved in this browser only. Publish to keep it for everyone.",
      "Unallocated in the bottom bar turns amber when lines add up to more than the budget.",
      "Ask AVA (bottom right, admins) can load a publisher schedule into the form for you to check.",
      "Made the campaign first? Add media on its campaign page opens this form for it, now or any time later.",
    ],
    links: [GLOSSARY],
  },
  "/mediaplans/mba/[mba_number]/edit": {
    title: "Edit a campaign",
    summary: "Change a plan and publish a new version. Clients and billing keep the last published version until you publish again.",
    steps: [
      ...PLAN_STEPS,
      { text: "If someone else has the plan open, a banner names them. Agree who saves first: the second save is refused if the published version moved." },
    ],
    tips: [
      "Save draft keeps your changes without changing what clients see.",
      "Creative and Trafficking are linked from the rail once the plan has an MBA number.",
    ],
    links: [GLOSSARY],
  },
  "/mediaplans/mba/[mba_number]/creative": {
    title: "Campaign creative",
    summary: "Upload and review creative for this campaign.",
  },
  "/mediaplans/mba/[mba_number]/trafficking": {
    title: "Trafficking",
    summary: "Generate platform names from the published plan lines so delivery can be matched back to each line.",
    tips: ["Names carry the plan code pacing uses to match delivery to the line. Rename here, not in the ad platform."],
  },
  "/mediaplans/mba/[mba_number]/ingest/[stageId]": {
    title: "Parse review",
    summary: "Check a publisher schedule the app has read before it goes into the plan.",
    steps: [
      { text: "Work down each row: accept, change or drop what was read." },
      { text: "Confirm to load the accepted rows into the plan form, then review and save the plan as usual." },
    ],
  },
  "/finance": {
    title: "Finance",
    summary: "Four parts: Month-end, Bill, Pay and Report. Money here is ex GST unless a page says otherwise.",
    steps: [
      { text: "Finance opens on Month-end. Each part in the sidebar has one row of tabs." },
      { text: "Pick the month and scope in the bar at the top. Every section uses it." },
      { text: "Work the month in order: To bill, then In Xero, then Owed." },
    ],
  },
  "/finance/invoicing": {
    title: "Bill: to bill",
    summary: "What each client should be invoiced this month, from the published plans' billing schedules.",
    steps: [
      { text: "Check each client card against its plans. Fix a wrong amount in the plan, not on the invoice." },
      { text: "Approve the rows that are right. Approve ready approves every row with no blocker, after you confirm." },
      { text: "Send to accounts sends the approved month as a pack. Send clearance emails the check against Xero drafts." },
    ],
  },
  "/finance/in-xero": {
    title: "In Xero",
    summary: "Match Xero draft invoices to the approved records before they are authorised.",
    steps: [
      { text: "Each draft shows the approved amount beside the Xero figure." },
      { text: "Match the pair, adopt the Xero figure, or mark the difference disputed." },
    ],
    tips: ["The nightly sync matches most invoices. Only what it could not match waits here."],
  },
  "/finance/owed": {
    title: "Owed",
    summary: "The debtors ledger from Xero: what clients still owe, by age. Amounts here include GST.",
  },
  "/finance/billing-partner": {
    title: "Billing partner",
    summary: "Packs for Advertising Associates for the billing month: build, send and download.",
  },
  "/finance/reports/true-up": {
    title: "True-up",
    summary: "Invoiced against the billing schedule for every published plan, by component and month.",
    steps: [
      { text: "Start with plans marked as needing action." },
      { text: "Open a row to see the months that differ, then fix the schedule or explain the difference." },
    ],
    tips: [
      "Only invoices approved and sent in Xero count as invoiced.",
      "A gap under $1 counts as a match.",
    ],
  },
  "/finance/costs": {
    title: "Pay",
    summary: "What we owe suppliers: supplier invoices, accruals, client-pays lines and fixed cost margin.",
  },
  "/pacing": {
    title: "Pacing",
    summary: "Delivery against plan for live campaigns. Figures run to yesterday.",
    steps: [
      { text: "The bar at the top holds everything: client first, then channel, search, the day, the view and More." },
      { text: "Today lists the lines that need you, most money at stake first. Press a counter card (Behind, Over pacing and so on) to see only those. Your campaigns lists every campaign in view with its state. On target shows the live lines that need nothing. Lines are grouped by channel: Search, Social, Programmatic, Direct digital, then Ad serving." },
      { text: "Click a line on Today or By channel to see its whole campaign: tiles, the campaign against plan, what to do in order, and every line." },
      { text: "By channel shows one table per channel, all at once. Only lines that need action trims every table." },
      { text: "All lines shows every line grouped by campaign." },
      { text: "On a wide screen each line shows its last 14 days as a small line (spend, or impressions on a counts-only line). It is left off where the platform's daily figures do not add up to the line, such as fixed cost, estimated and direct lines." },
      { text: "Open line shows one line over its flight: delivered against plan, its KPIs and its platform campaigns and ad sets." },
      { text: "Campaigns shows each live campaign at a glance. Open one for its detail." },
      { text: "Use Plan a scenario to test a budget change before you make it." },
    ],
    tips: [
      "Behind is under 90% of expected delivery, on track is 90% to 110%, ahead is over 110%, over pacing is 115% and above.",
      "Money at stake is where the line finishes if it keeps its share of expected, minus what was booked.",
      "Spend that reaches no line is on Data issues, under More. Match it there.",
      "Mark as actioned takes an issue off Today for 3 working days with your name on it. It comes back after that if it still needs action.",
      "Pacing opens on Mine: every campaign for your clients (the clients of campaigns you follow or own). Switch to All to see everyone's for this visit.",
    ],
  },
  "/data-quality/relabel": {
    title: "Relabels",
    summary: "Attach platform delivery that has not matched a plan line, and undo a relabel if it was wrong.",
    steps: [
      { text: "Pick a client or MBA on the Match tab." },
      { text: "Preview the relabel, check the lines it moves, then apply." },
      { text: "Unmapped lists recent delivery that attaches to no published line." },
    ],
  },
  "/tasks": {
    title: "Tasks",
    summary: "Tasks, projects, meeting follow-ups, and each client's notes, decisions and thread, for the team.",
    steps: [
      {
        text: "Quick add: type the task with @name for who, #client and the word due with a day (for example due friday), then press Enter. New task opens the full form.",
        anchor: "codex-quick-add",
      },
      {
        text: "Tasks opens on your open tasks, grouped by when they are due. Looking at switches between Me, one client and Agency. Agency shows open tasks by client and by person, with estimated hours against each person's week. The tiles on top are filters: press one to see those tasks. Narrow by client, status or priority; More filters holds the rest. Filtered to one client or MBA, you also see its notes, decisions and thread. Board shows every status, with Done for the last 14 days; Rows by client splits it by client.",
        anchor: "codex-filters",
      },
      {
        text: "Tabs: Inbox holds meeting follow-ups, AVA's proposals and Triage, and nothing becomes a task until you accept it. Projects holds project boards. Team holds the roster and templates.",
        anchor: "codex-tabs",
      },
      {
        text: "The bell shows what changed for you. Search finds tasks, notes, decisions, clients and plans.",
        anchor: "codex-header-actions",
      },
    ],
    tips: [
      "Notes keep every version. Decisions can't be edited: a new decision supersedes the old one, and both stay listed.",
      "Follow a client's thread to get its Monday brief at 08:30.",
      "The 08:30 email digest lists your unread items. Turn it off in the bell.",
    ],
  },
  "/tasks/[id]": {
    title: "A task",
    summary: "One task: its details, checklist, comments, links and history.",
    steps: [
      { text: "Change the status, assignee or due date at the top. Every change is in the history." },
      { text: "Comment with @name to tell someone. Link an MBA, a plan line, a meeting, an email or a file." },
      { text: "Ask AVA for a draft writes an update, summary or recommendation only you see. Post it as your comment, edited or not, or discard it." },
    ],
    tips: ["AVA can't read a task that came from an internal meeting."],
  },
  "/tasks/projects/[id]": {
    title: "A project",
    summary: "A project's tasks as a board or a list, with its sections and fields.",
    steps: [
      { text: "Drag a card to another column to change its status, or within a column to reorder." },
      { text: "Switch to List to sort and edit fields in a table." },
    ],
    tips: ["A private project shows only to its members."],
  },
  "/client": {
    title: "Clients",
    summary: "Client records: contacts, fees, platform accounts and the client's dashboard.",
    tips: ["A new plan loads its fee percentages from the client record when you pick the client. Check them before publishing."],
  },
  "/publishers": {
    title: "Publishers",
    summary: "Publisher records, schedule parsing profiles and material specs.",
  },
  "/scopes-of-work": {
    title: "Scopes of work",
    summary: "Create, edit and download scopes of work with their cost and billing schedule.",
  },
  "/admin/fixes-and-features": {
    title: "Fixes and features",
    summary: "What is being fixed and what is being added, and the step each one is at. Updated about 9:15am and 5:15pm on weekdays.",
    steps: [
      { text: "Open a row to see what it is, the clients it touches and what has happened so far." },
      { text: "Reword or hide a row if the update's wording is wrong. Your change stays until the row moves to its next step." },
    ],
    tips: ["Dates show when things happened, never when they will be done.", "Live items stay for 30 days, then move to Done."],
  },
  "/admin/features": {
    title: "Features",
    summary: "Turn features on and off. Each switch says what it does and what must be true first.",
    tips: ["Turn one switch on at a time and check the page it changes."],
  },
  "/dashboard": {
    title: "Dashboards",
    summary: "Campaign performance. Planned figures come from the published plan. Delivery comes from the ad platforms and runs to yesterday.",
    links: [GLOSSARY],
  },
  "/dashboard/[slug]/[mba_number]": {
    title: "Campaign dashboard",
    summary: "One campaign: where it is now, delivery by channel, and results against targets.",
    steps: [
      { text: "Where we are shows spend to date against plan: ahead, on track or behind." },
      { text: "Each channel section shows delivery against plan, day by day." },
    ],
    tips: ["A chart that says Awaiting first report fills in after the platform's first daily file."],
    links: [GLOSSARY],
  },
  "/knowledge": {
    title: "Knowledge Hub",
    summary: "Guides, platform playbooks, a glossary, calculators and a UTM builder.",
  },
}

export const HELP_TIPS = {
  dataQualityOpen:
    "Whole days since a check first found this problem. Over 3 days it is overdue: it shows in the pacing digest's overdue count and in the overdue view. Publish problems are listed whether or not publish refuses them yet. A resolved problem the check still finds opens again; a dismissed one does not come back.",
  planUnallocated: "Budget less everything allocated to lines. Amber means the lines add up to more than the budget.",
  planPublish:
    "Publish creates the version that clients, billing and pacing read. On a plan that is already published, Save draft keeps your work without changing what they see.",
  financeScope: "Every finance section uses this month and scope. Change it once here. If you are a client finance owner, finance opens on Mine (your clients); press All clients to see everyone.",
  clientFeeEffectiveDate:
    "A rate change takes effect from its date. A plan takes each fee at its start date: the latest change on or before that date, else the Fees box. Plans starting earlier keep their rate when saved again. Published versions never change.",
  lineTrackingType:
    "What kind of delivery data this line has. Tracked: platform or ad server data. Supplier reported: the supplier's own file. Assumed: even spend from the plan, nothing reports it. Not tracked: no delivery data. It starts on the line's default (marked). Change it only when this line's data differs from that.",
  abovePlanHold:
    "Held: this invoice would bill more than the plan. Either this month already has an invoice for the MBA, or the MBA's invoices so far plus this one come to more than the plan's total, by more than $1. It stays out of the pack until a finance admin gives a reason. The reason is stored with your name and the date, and covers this amount; if the amount above plan grows, the invoice is held again.",
} as const

export type HelpTipId = keyof typeof HELP_TIPS

/** The topic for a page, or its nearest parent's. */
export function helpTopicFor(pathname: string): HelpTopic | null {
  for (let p = pathname; p; p = p.slice(0, p.lastIndexOf("/"))) {
    const key = matchRoute(p)?.path
    if (key && HELP_TOPICS[key]) return HELP_TOPICS[key]
  }
  return null
}
