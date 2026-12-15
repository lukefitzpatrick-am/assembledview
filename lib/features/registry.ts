/**
 * Feature switches (0111). One registry for every on/off feature switch.
 *
 * Rule (Luke, 30 Oct 2026): a new feature adds an entry here, never a new
 * env var. Env vars are only for real secrets and config values.
 *
 * Each switch reads, in order:
 *   1. its feature_switches row (set on /admin/features), once 0111 is applied
 *   2. its old env var, so nothing changes on deploy before anyone toggles
 *   3. its default (off)
 * `source: "vercel"` switches stay env only: they are read in middleware,
 * which cannot query the database. The page shows them as "Set in Vercel".
 *
 * This module is pure (no server-only), so client code can import the keys
 * and labels. Server reads live in lib/features/server.ts.
 */

export type FeatureArea = "finance" | "reporting" | "planning" | "clients" | "platform"

export type FeatureToggleRole = "admin" | "finance_admin"

export type FeatureEnvParse =
  /** on, 1 or true, any case, trimmed */
  | "on_1_true"
  /** exactly "true" after trim */
  | "exact_true"
  /** exactly "true", untrimmed (AUTO_REPORTS_ENABLED) */
  | "exact_true_raw"
  /** "on", any case, trimmed */
  | "on_only"
  /** exactly "1" */
  | "exact_1"

export type FeatureDefinition = {
  key: string
  label: string
  description: string
  area: FeatureArea
  defaultOn: boolean
  /**
   * Server env var read when no switch row exists. Only switches that moved
   * off an env var on 30 Oct have one; new switches leave both out and fall
   * back to `defaultOn`.
   */
  envName?: string
  envParse?: FeatureEnvParse
  /** Sent to the browser in the root layout (client components read it there). */
  clientVisible: boolean
  toggleRole: FeatureToggleRole
  /** "switch": set on /admin/features. "vercel": env only (middleware). */
  source: "switch" | "vercel"
  /**
   * Also needs these switches on, transitively. `isFeatureOn` and the
   * browser snapshot resolve them (`effectiveFeatureOn`); no getter or
   * browser check repeats them (S16).
   */
  requires?: readonly string[]
  /**
   * A `migration_markers` key the switch's code assumes (S28 prep). Until it
   * exists the switch reads off and can't be turned on, so code behind it
   * never checks the marker or keeps a pre-migration path.
   */
  requiresMarker?: string
  /** Why a "vercel" switch can't move to the page. */
  vercelReason?: string
  /** Who confirms the switch is on in production and settles its retirement (S16). */
  owner: string
  /**
   * Days on in production before the next batch retires the switch: deletes
   * it, its off path, its off tests and any env fallback (S16, Q4). Default
   * `RETIRE_AFTER_ON_DAYS`. Retirement is a code batch, never automatic.
   */
  retireAfterOn?: number
}

export const RETIRE_AFTER_ON_DAYS = 14

export const FEATURE_DEFINITIONS = [
  {
    key: "true_up",
    label: "True-up report",
    description:
      "Finance > Reports > True-up: invoiced vs billing schedule by component and month, and the True-up link on Plan reconciliation.",
    area: "finance",
    defaultOn: false,
    envName: "TRUE_UP",
    envParse: "on_1_true",
    clientVisible: true,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "true_up_actions",
    label: "True-up fixes",
    description:
      "Fixes on the true-up page: carry or spread into the billing schedule, mark explained, one-offs, credit-note flags, invoice links and billing timing. Needs the true-up report on and migration 0109.",
    area: "finance",
    defaultOn: false,
    envName: "TRUE_UP_ACTIONS",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
    requires: ["true_up"],
  },
  {
    key: "finance_month_end",
    label: "Month-end and reconciliation",
    description:
      "Finance > Clients billing > Month-end: one row per client with the month's steps (PO, flags, approved, sent, in Xero), the reconciliation from July to date, and the owner and finance lead sign-offs. Sign-offs need migration 0164.",
    area: "finance",
    defaultOn: false,
    envName: "FINANCE_MONTH_END",
    envParse: "on_1_true",
    clientVisible: true,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
    requires: ["true_up"],
  },
  {
    key: "true_up_cron",
    label: "Monthly true-up run",
    description: "Runs the true-up at 7 am Sydney on the 2nd, saves the run and emails the summary. Needs the true-up report on.",
    area: "finance",
    defaultOn: false,
    envName: "TRUE_UP_CRON",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
    requires: ["true_up"],
  },
  {
    key: "xero_credit_notes",
    label: "Xero credit notes sync",
    description: "The nightly Xero sync also reads sales credit notes and stores them as negative invoices. Turn off if the sync starts failing.",
    area: "finance",
    defaultOn: false,
    envName: "XERO_SYNC_CREDIT_NOTES",
    envParse: "exact_true",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_revisions",
    label: "Billing revisions",
    description: "The billing revisions panel on media plans (bill ahead, move timing, undo), its routes and Ava's billing revision tools.",
    area: "finance",
    defaultOn: false,
    envName: "BILLING_REVISIONS",
    envParse: "on_1_true",
    clientVisible: true,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "fee_snapshot_write_once",
    label: "Fee snapshot write-once",
    description: "Each published version keeps its first fee snapshot. Off: every publish overwrites it.",
    area: "finance",
    defaultOn: false,
    envName: "FEE_SNAPSHOT_WRITE_ONCE",
    envParse: "on_only",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "client_invoices",
    label: "Invoices for clients",
    description: "Clients see their Xero invoices (paid, due, overdue) and PDFs on their dashboard. Admins see them either way.",
    area: "finance",
    defaultOn: false,
    envName: "CLIENT_INVOICES_ENABLED",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "overdue_digest",
    label: "Overdue invoice digest",
    description: "A weekday email to ops listing overdue Xero invoices.",
    area: "finance",
    defaultOn: false,
    envName: "OVERDUE_DIGEST_ENABLED",
    envParse: "exact_true_raw",
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "xero_differs_digest",
    label: "Weekly Xero check email",
    description:
      "UX1. On Monday (the 01:30 UTC overdue-digest run, after the Xero sync) each client's finance owner gets one email listing their clients' Xero invoices that differ from what the app expected (open Differs nobody adopted or disputed) and Xero invoices from the last 60 days that match no app billing. The ops list (Luke) gets every row, including clients with no finance owner. One send per week (recorded in report_digest_sends), the first on Monday 7 Dec 2026 (Luke, 30 Nov). On by default. Read only. Off: no email.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "fixed_cost_margin_from_date",
    label: "Fixed cost margin by the from date",
    description:
      "Finance > Publishers > Fixed cost margin reads each line's fixed cost from date (decision FC9, option C). On: a dated line shows \"Fixed cost from [date]\" on the line, the page and the Excel export, and each of its months is a before-the-date leg (actual) or a fixed cost from the date leg. The date's month is split by the FC6 rule: the days before the date carry their actual spend as billed, and the fixed cost leg is the month's billing less that spend, never below 0. Line, month and report totals don't change. Billing, true-up, accruals and Xero never read the date (FC3). Splitting the date's month needs the Snowflake view VW_PLATFORM_SPEND_LINE_DAY (FC9 migration); until it exists, or while the report reads platform spend from the pacing facts (fallback, when VW_PLATFORM_SPEND_LINE_MONTH can't be read), that month shows unsplit with a note. Lines costed from Xero bills show the date only (bills have no day grain). Also needs the fixed cost from a date and fixed-cost report on net media switches. Off: the report is exactly as before.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["fixed_cost_from_date", "fixed_cost_report_net"],
  },
  {
    key: "fixed_cost_margin_no_spend_yet",
    label: "Fixed cost margin: no spend yet is not margin",
    description:
      "Finance > Publishers > Fixed cost margin (C-185). Today a platform-cost line's month with billing and no platform spend recorded counts as margin of the whole billed amount (100%). On: such a month before the current Melbourne month shows \"Billed, no spend recorded\", its margin is blank, and it is left out of margin totals and margin %. A later month is left out of margin the same way (\"Future month, no spend yet\"). The current month keeps today's rule (month to date, spend still arriving). Lines costed from Xero bills already work this way. This can move the report's margin down: a month billed before its platform spend lands leaves margin until spend is recorded. Billed and cost don't change. Billing, true-up, accruals and Xero never read it. Off: the report is exactly as before.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "finance_melbourne_month",
    label: "Finance: the current month is the Melbourne month",
    description:
      "Finance (B43, B34 Q3). Today the finance \"now\" is the server's month, which is UTC on Vercel: for the first 10 hours of each month (11 in daylight saving) the Finance pages still treat the month before as current. On: the current-month billing tile on the Finance summary, the scope's current month on the Publishers tabs, and the default range (current financial year, ending at the current month) on the Finance summary, Publishers, client pays, fixed cost margin and investment cut views and the Finance hub's scope bar use the Melbourne month, and 1 July starts the new financial year at Melbourne midnight (also for the investment explorer's and measure picker's agency economics block on past years). Only those first hours of a month differ; the rest of the month is the same either way. Billing months, invoices, Xero, true-up and accruals are not changed. Nothing needs to be in place first. Off: the server's month, as before.",
    area: "finance",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_balancer",
    label: "Billing balancer",
    description: "Manual billing edits keep the line total by moving the difference into a balancer month.",
    area: "planning",
    defaultOn: false,
    envName: "NEXT_PUBLIC_BILLING_BALANCER",
    envParse: "on_1_true",
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "plan_drafts",
    label: "Plan autosave drafts",
    description: "Autosave in the media plan editor (browser every 3 seconds, server every 15) and the Save draft button.",
    area: "planning",
    defaultOn: false,
    envName: "NEXT_PUBLIC_PLAN_DRAFTS",
    envParse: "on_1_true",
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "expert_package_quantity",
    label: "Expert grid package quantity",
    description:
      "Applying an expert grid saves a package line's deliverables as the quantity entered, on every channel (decision D1). On also treats every package line as having no unit target, like fixed cost (P14): pacing, client dashboard and deck planned deliverables, the CM360 spend estimate, modelled programmatic spend (C-171) and KPI plan deliverables ignore a package quantity. This clears planned deliverables on existing OOH, radio, TV and newspaper package lines that already carry a quantity (47 live lines on 3 Nov 2026). Also needs the fixed-cost report on net media switch (Snowflake treats package as time based only on net media). Off: the Digital Video, Digital Display, Social, Search, Influencers, Integration and programmatic grids save 0 and the Newspaper and Magazines grids save 1, as before. Turning it off after it was on puts saved package quantities back as targets everywhere. Budgets and billing don't change either way.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["fixed_cost_report_net"],
  },
  {
    key: "expert_package_inclusions_quantity",
    label: "Expert grid package inclusions quantity",
    description:
      "C-168 (c). Applying the Digital Video, Digital Display, Social, Search, Influencers, Integration, programmatic, Newspaper or Magazines expert grid saves a package inclusions line's deliverables as the quantity entered, rounded, as OOH, Radio, Cinema, TV, BVOD and Digital Audio already do. Budgets stay $0 either way. The quantity is then that line's planned deliverables everywhere it is read: pacing, KPI, exports and finance deliverables. Ad serving prices it as impressions, like a bonus line, so an ad served line now bills ad serving on it (today on 1). Lines already saved keep 1 until their grid is applied again. Off: those grids save 1, as before. Nothing needs to be true first.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "card_package_quantity",
    label: "Package quantity on the card",
    description:
      "S3 (C-168 (a), C-301). A package line's card shows its quantity as a box the planner types into, on every channel except Television (which keeps its TARPs field), and saves it as the burst's deliverables (bursts[].calculatedValue, no change to the saved shape). OOH and Cinema then keep the typed quantity when the card's budget, rate or fee changes, instead of working package out as budget over rate. The publish check's package rule reads the same value, so a package burst with a budget and no quantity can now be fixed on the card. Off: the card shows the quantity read-only, and OOH and Cinema work package out from budget and rate, as before. Nothing needs to be true first.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "publisher_guard",
    label: "Publisher guard on publish",
    description:
      "Publishing a media plan is blocked when a line names a publisher that isn't in Publishers, or a production line has no publisher. A media line with no publisher publishes with a warning. Admins get an Add to Publishers button (decision Q4). Turn on after the B19 publisher merge SQL has run. Off: publish checks no publishers, as before.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_ghost_row_guard",
    label: "Duplicate old-id billing rows: warn and stop save",
    description:
      "The media plan editor checks the billing schedule it loads for an old line id (pre-May ML code, no code, or the old production id) and the current id of the same line, both with money in the same month, which counts that line twice (decision Q16; hema001 v6 and v7, malay003 v4, malay004 v3 and v4 and BOSS001 v14 on 3 Nov 2026). On: a notice names each line and both amounts, the MBA billing window lists each pair with a \"duplicate of\" chip, the editor logs it to app notifications, and Save is refused until the planner chooses \"Keep the current rows\", which removes the old-id rows from this edit only. Saved data is never changed or deleted; the next save writes a new schedule from the plan lines. Off: no check, as before.",
    area: "planning",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_ghost_row_finance_guard",
    label: "Duplicate old-id billing rows: stop finance saves and flag invoices",
    description:
      "The finance side of the duplicate billing row check (MB-37, decision Q16; the editor side is billing_ghost_row_guard). A schedule that holds an old line id (pre-May ML code) and the current id of the same line, both with money in the same month, counts that line twice. On: the billing schedule update (Alter Billing and inline invoice amount edits, PATCH /api/mediaplans/versions/[id]/billing-schedule) is refused with a message naming each line, month and both amounts, and nothing is written; Alter Billing names the pairs and offers \"Keep the current rows\", which removes the old-id rows from that edit (and moves its original total down by the same amount) before Save; an old-id row left with money after its current-id row was zeroed is refused the same way, in Alter Billing and in the update (against the stored schedule), so the line never bills under the old id alone; and the Invoicing page flags each invoice draft that holds a doubled line, naming it, without dropping any row. Saved data is never changed by the check itself. No-code and old production ids are not checked here (the loaded lines are needed to prove them; the editor check does that). Off: as before. Nothing needs to be true first.",
    area: "finance",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "burst_overlap_warning",
    label: "Overlapping bursts: page warning",
    description:
      "The media plan create and edit pages (DQ-5, Q33). On: every line with two bursts whose dates overlap (Sydney civil days, both ends inclusive) is listed in the builder issues, one warning per line naming the first overlap, and the save rail says how many lines overlap. Warn only: saving and publishing are never blocked. The card's own overlap banner under the bursts is already on for every channel and does not read this switch. Off: no page warning, as before. Nothing needs to be true first. Live 13 Nov 2026: 19 lines on 12 published plans overlap.",
    area: "planning",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "publish_validation",
    label: "Publish validation: refuse the hard list",
    description:
      "Every publish (the plan pages' Save and Publish, POST /api/plans/save, the schedule ingest accept, billing revisions and true-ups, and the PATCH publish stamp) runs one validation set (decision S1 A). On: publish is refused with a 422 that names each line when a line has no publisher, a burst ends before it starts, two bursts on one line share a day, a burst runs outside the plan dates, or a package line has a burst with a budget and no quantity (bursts[].calculatedValue 0 or blank, until S3 adds a typed quantity). The plan pages stop the publish before the request and list each problem in the issues rail; Save draft still works. The publisher guard then checks only typed names that aren't in Publishers (blank publishers are this switch's). Off: the plan pages still list the same problems as warnings after a publish, and nothing is refused, as before. Before turning on: run the S1 SELECT in the media plans module page and have each plan owner fix the lines it lists (17 Nov 2026: 19 plans with no publisher, 12 with overlapping bursts, 33 with bursts outside the plan dates, 3 with a burst ending before it starts, 4 with a package burst with no quantity). Needs expert_package_quantity on (V36 A): without it, package lines saved from the digital, social, search, integration and programmatic grids are refused, so turning it off is refused while this is on.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["expert_package_quantity"],
  },
  {
    key: "billed_months_choice",
    label: "Publishing over invoiced months: keep billed rows",
    description:
      "On by default: Luke confirmed the V48 keep rule on 30 Nov 2026. A new published version that would change a month already invoiced must say what happens to it (decision S2 A). Invoiced means a finance record for the MBA and month that was sent to accounts, matched to a Xero invoice, marked billed, or a Xero invoice raised outside the app; with FINANCE_PERIODS on, a closed period too. Approved and not sent is not invoiced. On: the plan page's Save and Publish lists each changed invoiced month with what it billed and what the new version would bill, and asks to keep the billed rows (selected) or adjust with a credit (S11, available only with billing_credits on). Keep (V48 A) leaves the invoiced months exactly as billed and moves each line's difference to its next open month (not invoiced, not locked, not past), as billing overrides, so every line still bills its total once and the next save does not ask again. Refused, with nothing written: a cut below what is already invoiced unless the planner chooses adjust with a credit (billing_credits), a change to ad serving in an invoiced month, and a partial MBA line that also bills outside the MBA's months. Without a choice the save route answers 409 and writes nothing. Billing revisions and the PATCH publish stamp cannot keep, so they refuse a change to an invoiced month (true-ups and their undo are exempt: a true-up sets invoiced months to what Xero invoiced, its undo puts back what was there). Off: nothing is read and every publish goes on as before, replacing invoiced months' billing. The gate compares a new version with the published tip, so plans whose published billing already differs from what was invoiced (the S2 SELECT on the finance billing module page: 94 plans on 30 Nov 2026) are not asked about that gap; the true-up still sees it.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_credits",
    label: "Billing credits: credit notes for money owed back (S11)",
    description:
      "Off by default. Luke confirmed on 1 Dec 2026 that a credit counts in the month it is raised and that the app stays ex-GST (Xero adds GST as on the invoice it corrects); turn on after his smoke. On: when a new published version cuts a line below what is already invoiced, the planner can choose Adjust with a credit. Invoiced months keep their billed rows, the difference moves to open months as with keep, and what open months can't absorb comes off the invoiced months and is owed back on a credit note: its own finance record, dated the month it is raised, linked to the invoices it corrects, with one negative line per plan line. A finance admin approves it on Send to accounts, which lists it for accounts to key as a credit note in Xero (the app never writes to Xero). An approved credit counts against the above-plan hold in the same send. Off: Adjust with a credit is shown but refused, as before. Needs billed_months_choice on. Turn on xero_credit_notes too, so keyed credit notes show on the true-up.",
    area: "finance",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "finance_admin",
    source: "switch",
    requires: ["billed_months_choice"],
    owner: "Luke",
  },
  {
    key: "partial_mba_billing_guard",
    label: "Partial MBA: billing months and the billing vs delivery check",
    description:
      "The media plan editor's partial MBA (decisions M8, Q11 to Q14). The partial MBA fee follows each line's fee billing months everywhere, switch or not (decision S4). On: when the working billing has no line rows the partial MBA starts from the auto billing months, not the delivery months; and the MBA billing window shows each selected month and line where billing and delivery differ, with a one-line note on the save rail. Client pays for media lines show as expected. Channels added after an old partial MBA was set show as approved. Warn only, never blocks. Off: as before.",
    area: "planning",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "channel_client_fees",
    label: "Client fees on traditional and direct digital",
    description:
      "Client fees on TV, radio, newspapers, magazines, OOH, cinema, digital display, audio and video, BVOD, integration and influencers (decisions P3, P12 and B22; migration 0113). On: the client form shows these 12 fee fields to admins, and the media plan editor reads them from the client, so the next save of a plan bills them. A blank field is 0%. A blank Influencers field uses the Content Creator rate. Off: the form hides the 12 fields and the editor ignores them (Influencers keeps the Content Creator rate), as before, and client saves on the server drop them. Turning it off after a rate is set drops that fee from the next save of that client's plans. Saved and published plans don't change until they're saved again.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "client_fee_rate_history",
    requiresMarker: "0120_client_fee_rates",
    label: "Client fee rates from a date",
    description:
      "A client fee rate can change from a date (decision S4). On: the client page gets a Rate changes panel for admins (pick a fee, a rate and the date it takes effect from; delete a change), and the media plan editor takes each client fee at the plan's start date: the latest change on or before that date, else the client's fee box. So a change from 1 March reaches plans starting on or after 1 March, and a plan that started before keeps its rate when it is saved again. Media plan workbooks with no billing fee rows (drafts, and older versions) put the Service Fee in its billing months, not its delivery months. Published versions never change (the fee snapshot is frozen at publish). Needs migration 0120 (client_fee_rates): until it runs this switch reads off and can't be turned on. Off: no panel, the editor reads the fee boxes only and the workbook Service Fee follows delivery months, as before, and /api/clients/[id]/fee-rates is 404. Changes entered stay stored and count again when it is turned back on.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "invoice_lines_by_targeting",
    label: "Invoice rows split by targeting",
    description:
      "Search, social, programmatic and integration lines that share a platform and bid strategy keep their own invoice row when their targeting differs (C-446, Luke 29 Nov 2026). On: the finance downloads (Clients billing review Excel and CSV, Send to accounts workbook and CSV, client hub Excel export) add the line's targeting to its description, for example \"Google Ads - AM - Maximize conversions - Pre approved keywords - Men\". Lines with the same targeting still merge, a supplier left with more than one row gets a display-only subtotal row, and invoice totals don't change. Nothing needs to be in place first. Off: those lines merge into one row per platform and bid strategy, as before.",
    area: "finance",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_compute_on_read",
    label: "Billing amounts worked out when read",
    description:
      "A billing amount is worked out from the published plan each time it is read, and a stored copy is used only once the invoice is approved or sent (decision S12). On: the Invoiced vs expected report and Plan reconciliation read a media billing record that is not yet approved, sent to accounts, matched to a Xero invoice or billed at what the plan bills that month now (the To bill figure; nothing when the plan no longer bills the month; Plan reconciliation then shows the To bill figure as finance), not the amount stored when the record was first saved. Approved and sent records, and SOW and retainer records, keep their stored amounts, and nothing stored is changed. Nothing needs to be in place first. Off: both reports read the stored amounts, as before.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_above_plan_hold",
    requiresMarker: "0121_billing_above_plan_reasons",
    label: "Hold billing above plan",
    description:
      "A media invoice that would bill above plan is held before it goes to Xero until finance gives a reason (decision S14). Above plan: what is already invoiced for the MBA this month plus this invoice is more than the plan bills this month, or what is already invoiced in every month plus this invoice is more than the plan bills in total, by more than $1. On: Send to accounts leaves a held invoice out of the pack and lists it with the amount above plan and a reason form for finance admins; a reason stored with who and when lets it go, until the amount above plan grows past the amount the reason covers. SOW and retainer invoices are not held. Needs migration 0121 (billing_above_plan_reasons): until it runs this switch reads off and can't be turned on. Off: Send to accounts sends every approved invoice, as before, and /api/finance/billing/above-plan-reason is 404. Reasons stay stored and count again when it is turned back on.",
    area: "finance",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billed_xero_by_client_month",
    label: "Xero invoices with no MBA matched by client and month",
    description:
      "A media Xero invoice imported with no MBA number counts for no MBA, so per-MBA billed misses it (C-405, Luke 29 Nov 2026: match by client by month). On: such an invoice counts for an MBA when exactly one MBA of the same client has a billing record in the invoice's billing month. None or several: it stays with no MBA (never a guess, never a split). An invoice an app record is matched to is left alone, and nothing is attributed while that client has a record in that month that is sent but not yet matched (it may be the same invoice), so nothing counts twice. Changes billed per MBA in the above-plan hold and Ava's finance summary. Nothing is stored or changed. Off: as before.",
    area: "finance",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_send_approved_lines",
    requiresMarker: "0126_finance_billing_approved_lines",
    label: "Send the approved lines to accounts",
    description:
      "Send to accounts sends what was approved, not what the plan says now (C-403 option A). On: an approved invoice goes out at its approved amount with the lines stored at approval, and the CSV and workbook show those lines. An invoice approved before migration 0126 has no stored lines: it goes out with today's lines when its plan has not changed since approval, and is left out and listed for re-approval when it has. An invoice whose lines do not add up to the approved amount is also left out and listed. The above plan hold checks the amount sent. Needs migration 0126 (finance_billing_records.approved_lines): until it runs this switch reads off and can't be turned on. Off: Send to accounts sends the plan's amount and lines now, as before.",
    area: "finance",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "export_sheet_visibility",
    label: "Export sheets by audience",
    description:
      "Each workbook sheet carries a visibility: internal, supplier or client (decision S15). On: a client download of a media plan or AA media plan workbook (campaign card menu, campaign page, AA render) keeps only client sheets, so Monthly by supplier is left out; the AA pack zip keeps only supplier sheets (today all of them); staff downloads keep every sheet. It changes no workbook content: the AA client-pays lines are their own switch. Off: every caller gets the whole stored workbook, as before.",
    area: "reporting",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "aa_client_pays_lines",
    label: "AA workbook lists client-pays lines",
    description:
      "Advertising Associates workbooks list client-pays lines (decision S15: always shown and marked). On: the AA Media Plan sheet shows each client-pays line marked Client pays (media lines at $0), and Insertions lists it at $0 with a Client pays column. AA totals and Monthly by supplier do not change. Applies to AA workbooks rendered while it is on: publish, regenerate, the AA render and the AA pack. Stored files change only when a version is published or regenerated. Off: the AA layout leaves client-pays lines out, as before.",
    area: "reporting",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_partner_pack_job",
    label: "AA pack built on the 17th",
    description:
      "A scheduled job builds the Advertising Associates pack for the month on the Melbourne 17th at 17:00 AEDT (16:00 AEST) (decision S15). It builds a draft pack of every plan still due, the same pack Build pack makes, created by billing-partner-pack-job, and records the run once per month in the digest log before it builds, so a second run for the same month does nothing; a failed build clears that record. A draft already waiting for the month (built by hand) stops the job. It never emails AA: staff download the draft, send it and press Mark sent, as today. Nothing due means no pack and no record. Off: the job does nothing and packs are built by hand, as before.",
    area: "finance",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "billing_partner_pack_one_draft",
    label: "One AA draft pack a month",
    description:
      "Build pack refuses a second draft Advertising Associates pack for a month while one is still waiting (C-412, decision S15 Q6). The job already skips a waiting draft; this stops a hand build after the job's draft, or two hand builds, making two drafts that could both be marked sent. Mark the waiting draft sent first, then build again. Off: a second draft can be built, as before.",
    area: "finance",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "fixed_cost_from_date",
    label: "Fixed cost from a date",
    description:
      "A fixed cost media line can start fixed cost on a date inside its flight (decision FC2). Days before the date keep the line's actual delivery; from the date it reports fixed-cost spend. Shows the date field beside the Fixed Cost Media box, checks it on save, sends it to Snowflake, and splits client dashboards, decks and pacing by day. The fixed-cost margin report reads the date only when its own switch, Fixed cost margin by the from date, is on too (FC9). Also needs the fixed-cost report on net media switch (the remainder after the date is net media). Run SQL 0115 and the Snowflake ALTER first. Off: the field is hidden and every reader treats the line as fixed cost for the whole flight, as before.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["fixed_cost_report_net"],
  },
  {
    key: "fixed_cost_report_net",
    label: "Fixed-cost report on net media",
    description:
      "The nightly Snowflake snapshot sends each fixed-cost burst's net media and Melbourne start and end days, so the fixed-cost report (SP_REFRESH_FIXED_COST_REPORTED_DAILY, B23 version) reports net media, not the fee-inclusive budget (decision FC4), on Melbourne days, and cleans up rows outside the bursts. Changes reported spend on fee-inclusive fixed-cost lines from the next morning. Needs the B23 procedure and the Snowflake ALTER. Off: the snapshot sends nothing new and the procedure keeps the gross budget and UTC days, as before. Turning it off also turns the package rule off (Expert grid package quantity needs this switch), so saved package quantities become targets again.",
    area: "reporting",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "hub_delivered_dedupe",
    label: "Hub Delivered counts social and search once",
    description:
      "Hub and campaign strip Delivered: the Direct (fixed-cost) leg left out only programmatic lines, so a fixed-cost social or search line with platform delivery counted its platform spend and its reported spend (BICAU001SM1 and SM2 on 3 Nov 2026). On: the Direct leg also leaves out social and search lines the snapshot already counts; plan-only social lines keep the Direct leg. Off: as before. Independent of the fixed-cost switches (Luke, 3 Nov 2026).",
    area: "reporting",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "web_search",
    label: "Web & search for clients",
    description: "Clients see their Web & search tab once their report is published. Admins see it either way.",
    area: "reporting",
    defaultOn: false,
    envName: "FEATURE_WEB_SEARCH",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "creative_performance",
    label: "Creative performance",
    description: "The Top 3 strip and ads inside each delivery line on campaign dashboards, and creatives in report decks. Off is hidden for everyone.",
    area: "reporting",
    defaultOn: false,
    envName: "FEATURE_CREATIVE_PERFORMANCE",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "auto_reports",
    label: "Monthly auto reports",
    description: "The 4th and 5th of the month crons queue and build one report deck per live MBA.",
    area: "reporting",
    defaultOn: false,
    envName: "AUTO_REPORTS_ENABLED",
    envParse: "exact_true_raw",
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "platform_accounts_web",
    label: "GA4 and Search Console accounts",
    description: "Offers GA4 and Search Console in a client's Platform accounts.",
    area: "clients",
    defaultOn: false,
    envName: "NEXT_PUBLIC_PLATFORM_ACCOUNTS_WEB",
    envParse: "exact_1",
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  /*
   * codex_v2 keeps its CODEX_V2 env fallback until a switch row exists in
   * production (F1, B36). The env value in production is unverified, and
   * dropping the fallback first could switch Codex off. resolveFeature
   * already prefers the row: once the row exists, CODEX_V2 is not read while
   * the switch table is readable. When the read fails (database error, or
   * the 0111 marker read fails) every switch falls back to env, codex_v2
   * included, until the next read. Step 4 closes that.
   * Steps (Luke):
   *   1. On the production /admin/features page, Platform > Tasks (Codex)
   *      shows On or Off with source "Env var CODEX_V2": that is the live
   *      env value. (Or Vercel > avmediaplan > Environment Variables.)
   *   2. Press "Save current values" there. It writes a row at the value
   *      shown, so nothing changes for anyone, and the source becomes Switch.
   *      Turn Codex on only after the F14 Ava patches are deployed.
   *   3. Check: SELECT key, enabled FROM feature_switches WHERE key = 'codex_v2'.
   *   4. A later small change removes envName and envParse below (and the
   *      CODEX_V2 env var can then be deleted in Vercel).
   */
  {
    key: "ava_data_query",
    label: "Ava: query Supabase and Snowflake",
    description:
      "Ava gets query_data: her own read-only SELECT on Supabase (as ava_readonly, the tables already granted to her) or Snowflake ASSEMBLEDVIEW.MART (as role AVA_READONLY, no secondary roles), at most 200 rows. Admins only, never on /tasks. Before turning on: run sql/snowflake/roles/AVA_READONLY.sql in Snowsight (Supabase needs nothing new). Off: Ava has only her purpose-built tools.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_sharepoint",
    label: "Ava: read client SharePoint files",
    description:
      "Ava gets search_client_files: she finds and reads files on the SharePoint site of the client in context (or the client the user names), and no other site. Read only, text from pdf, docx, pptx, xlsx, csv, txt, md and json. Never on /tasks. Before turning on: on the AssembledView Entra app add Graph application permission Sites.Selected (admin consent), grant it read on each client site (cli-*), and set M365_TENANT_ID, M365_CLIENT_ID and M365_CLIENT_SECRET in Vercel. Off: Ava can't see SharePoint.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_shell_create",
    requiresMarker: "0150_campaign_setups",
    label: "Create campaign: make the campaign before its plan",
    description:
      "Campaign path phase A (Luke decided Q290-329, 10 Dec 2026). On: + Create in the top bar, Create campaign on the Campaigns list and home open the Create campaign screen. Create reserves the MBA, saves the campaign as Planned with no plan yet (a shell, campaign_setups), makes the account lead and team followers, makes the campaign tasks, holds the brief files, then the campaign page sets it up in Teams (needs m365_campaign_create too) and files the brief in 01. Brief. Start the plan opens the plan form on that MBA. Shells show on the Campaigns list and home. Needs migration 0150. Off: nothing changes; the old Create opens the plan form as today and POST /api/campaigns/setup is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "plan_private_drafts",
    label: "Campaign path: private drafts (Publish sends to the client)",
    description:
      "Campaign path phase E (Q312, Luke decided 10 Dec 2026). On: Save keeps a private draft and Publish sends a version to the client. On a published plan Save writes the person's working draft (plan_working_drafts) and leaves the published version alone; on an unpublished draft version Save overwrites it. The plan pages show Publish beside Save. A brand new plan's first Save still publishes v1, as before the interim setting, because pacing and finance read the newest version of a plan that has none published. Off: every Save publishes, exactly as today (the interim setting, C-78).",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "plan_publish_note",
    requiresMarker: "0152_campaign_review_records",
    label: "Campaign path: a note on each published version",
    description:
      "Campaign path phase E (Q318, Luke decided 10 Dec 2026). On: the plan edit page's Review button shows each published version with a one-line note of what changed since the version before it that was sent. AVA drafts it from the plan's Changes (only what changed, never a new figure); the person edits it, saves it or says no note is needed. It never blocks Publish. Staff only: clients never see the note. Needs migration 0152. Off: no notes and the note actions on /api/mediaplans/mba/<mba>/review are 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_approval_upload",
    requiresMarker: "0152_campaign_review_records",
    label: "Campaign path: upload the client approval",
    description:
      "Campaign path phase E (Q305, Luke decided 10 Dec 2026). On: the plan edit page's Review button can upload the signed MBA or the approval email (.pdf, .eml, .msg, .png, .jpg, up to 4 MB) against a published version. AV saves it as a new file in the campaign's 07. MBA & PO as \"<MBA> - Client approval - v<n> - <yyyymmdd>.<ext>\" (never over a file) and lists it; Remove archives the row and leaves the file in Teams. The account lead then sets Approved as today; the status is never changed for them. Needs migration 0152 and the campaign linked to Teams. Off: no upload and /api/mediaplans/mba/<mba>/review/approval is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_publish_files_to_teams",
    requiresMarker: "0149_m365_links_status",
    label: "Campaign path: file each published plan into Teams",
    description:
      "Campaign path phase E (Luke decided 10 Dec 2026). On: after each publish, AV copies that version's stored media plan workbook into the campaign's 06. Media Plan Archive and its MBA PDF into 07. MBA & PO, as new files (never over a file). Best effort after the save: it never slows or fails a publish, and each run is logged. A campaign not linked to Teams is skipped. Off: nothing is copied.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_booking_warning",
    requiresMarker: "0149_m365_links_status",
    label: "Campaign path: warn on booking before approval",
    description:
      "Campaign path phase E (Q319, Luke decided 10 Dec 2026). On: the plan edit page and the trafficking page show a warning when files are in the campaign's 08. Confirms & IOs while the campaign isn't Approved or Booked. It never blocks. Reads the folder only. Off: no warning and the warning read is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "pacing_digest_to_followers",
    requiresMarker: "0138_campaign_follows",
    label: "Campaign path: pacing digest to followers",
    description:
      "Campaign path phase F (Q320, Luke decided 10 Dec 2026). On: the Tuesday and Friday pacing digest also goes to each person who follows a campaign, one email each, listing only the campaigns they follow (no data checks, relabels or queues; those stay in the ops email, which is unchanged). Nobody who follows nothing gets one. The plan edit page's Live button shows the same flags for that campaign from the latest pacing snapshot. Off: the digest goes to the ops list only, as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_optimisation_log",
    requiresMarker: "0153_campaign_optimisations",
    label: "Campaign path: optimisation log",
    description:
      "Campaign path phase F (Q321, Luke decided 10 Dec 2026). On: the plan edit page's Live button has the optimisation log: date, line (picked from the published plan, or the whole campaign), change, why, and who (the person signed in). Remove archives the entry. It replaces the CAM-18 workbook for new campaigns and feeds the PCA. Needs migration 0153. Off: no log and its part of /api/mediaplans/mba/<mba>/live is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_month_end_card",
    requiresMarker: "0154_campaign_month_end_marks",
    label: "Campaign path: month-end card",
    description:
      "Campaign path phase F (Q323, Luke decided 10 Dec 2026). On: the plan edit page's Live button shows a month-end card for each month the campaign runs: partner proformas in, AA proforma in and delivery locked (ticked by hand; for the AA proforma a file in 13. Advertising Associates changed in that month or by the 15th of the next shows as found) and invoiced (read from the finance hub's billing for that month). A view only: billing logic, schedules and Xero are never changed. Needs migration 0154. Off: no card and its part of /api/mediaplans/mba/<mba>/live is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "client_wip_view",
    requiresMarker: "0151_campaign_step_marks",
    label: "Campaign path: client WIP view",
    description:
      "Campaign path phase F (Q322, Luke decided 10 Dec 2026). On: the client hub links to a WIP view (/client/<slug>/wip): each current campaign's step, status, whether a client approval is waiting, pacing flags from the latest pacing snapshot, and billing this month from the finance hub. Read only. It replaces the Working WIP spreadsheet for campaigns; the spreadsheet keeps anything that is not a campaign and anything about people. Staff only. Off: no link and the page is not found.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_path_strip",
    requiresMarker: "0151_campaign_step_marks",
    label: "Campaign path: the seven-step strip",
    description:
      "Campaign path phase C (Luke decided Q290-334, 10 Dec 2026). On: the campaign page and the plan edit page show Brief, Set up, Plan, Build, Review, Live, Report beside the status, with the step the campaign is on. Staff tick Brief confirmed, Response presented, Peer reviewed (optional, per version, no warning) and Close campaign (once it has ended; Report shows the PCA due 4 to 6 weeks after the end; a campaign that never ran is cancelled instead). Untick archives the tick. The strip never changes the status. Campaigns made before Create campaign show steps 1 to 3 as Before AV. Needs migration 0151. Off: no strip and GET/POST /api/mediaplans/mba/<mba>/path are 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_load_responses",
    requiresMarker: "0149_m365_links_status",
    label: "Campaign path: Load into plan from 04. Media Responses",
    description:
      "Campaign path phase D (Q316, Luke decided 10 Dec 2026). On: a campaign linked to its Teams folder shows Responses in 04 on its campaign page and plan edit page: the files in 04. Media Responses and one level of partner subfolders. Read into plan reads the picked .xlsx (or .pdf, with ava_plan_drafts on) with the existing publisher schedule ingest and opens its review page; the review page loads the lines into the plan form and a person saves. Reads the campaign folder only through the provisioning certificate; never writes, renames, moves or deletes in Microsoft 365. Off: no button and GET/POST /api/mediaplans/mba/<mba>/responses are 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_response_skeleton",
    requiresMarker: "0149_m365_links_status",
    label: "Campaign path: AVA drafts the response skeleton",
    description:
      "Campaign path phase D (Q317, Q333, Luke decided 10 Dec 2026). On: Draft response skeleton on a linked campaign sends AVA the files in 04. Media Responses and 01. Brief (capped), the published plan's lines if there is one, and the client's brain notes. AVA writes the skeleton of the response in the CAM-08 order (the ask, what we learned, the recommendation, implementation by partner, measurement, decision and next steps) and AV saves it as a new PowerPoint on the Assembled brand template in 05. Campaign Presentations (\"<MBA> - Response skeleton - <date>.pptx\", never over an existing file). Every figure names the file it came from; gaps show in red as To fill. AVA never sends it. Off: no button and POST /api/mediaplans/mba/<mba>/response-skeleton is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "campaign_shell_ava_prefill",
    requiresMarker: "0150_campaign_setups",
    label: "Create campaign: AVA fills fields from the brief",
    description:
      "Campaign path phase A, last commit (10 Dec 2026). Needs campaign_shell_create on. On: dropping a brief file (PDF, Word, PowerPoint, Excel, .eml or an image, up to 4 MB) on the Create campaign screen sends that one file and the client's name and brain notes to AVA, which fills only empty fields among name, start, end and budget, each marked \"Filled by AVA, check it\". AVA never presses Create; nothing is saved and the file is not kept by this call. Off: the screen never calls AVA.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "m365_campaign_create",
    requiresMarker: "0149_m365_links_status",
    label: "Microsoft 365: set up a campaign in Teams",
    description:
      "Phase 1 of one place to create (Luke approved 9 Dec 2026). On: a campaign whose client is linked to its Team gets Set up in Teams on its edit page: AV makes a standard channel \"<campaign> - <MBA>\" in the client's Team, its folder, and the folders from the campaign folder template (Admin > M365 reconciliation), adds the people picked to the Team and makes them follow the campaign. Never renames, moves or deletes anything; a channel of the same name stops it. Needs migrations 0148 and 0149 and the provisioning certificate (M365_PROVISIONING_CERT_PEM_BASE64) with Channel.Create, TeamMember.ReadWrite.All and write on the client sites. Off: the button is hidden and POST /api/admin/m365-links/campaign is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "m365_campaign_audit",
    requiresMarker: "0149_m365_links_status",
    label: "Microsoft 365: link an existing channel or folder, and the Teams audit",
    description:
      "Luke asked 14 Dec 2026; Q420 decided: show first, change only on Fix. On (with m365_campaign_create): Set up in Teams also offers Link an existing channel or folder, a list of the client's unlinked top folders (MBA matches first) with any channel of the same name. A linked campaign shows the Teams audit: the channel name against \"Campaign Name - MBA Number\" and each template folder as OK, Rename (one near miss: same number or same words) or Add. Nothing changes until a person ticks changes and presses Fix. Fix renames the channel (Teams then renames its folder), renames the near-miss folders and adds the missing ones. Never moves or deletes; other folders are left alone. Channel rename needs ChannelSettings.ReadWrite.All on the provisioning app. Off: the Add missing folders check shows as before and the new GET/POST paths are 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "m365_link_picker",
    requiresMarker: "0149_m365_links_status",
    label: "Microsoft 365: one picker to link clients and campaigns to Teams",
    description:
      "Luke asked 14 Dec 2026 for one consistent, easy way to find and link a Team or channel. On: the client hub offers Link to Teams (every Team, the one ending in the client code first, no typing); Admin > M365 reconciliation links a Team to an AV client from a searchable list instead of typing a code and pasting a site; campaigns use the same picker (with m365_campaign_audit), offering the client's Team first when the client isn't linked. The site is /sites/cli-<code> unless a person pastes another. Nothing is made or changed in Microsoft 365. Off: the old typed fields and buttons, and GET/POST /api/admin/m365-links/client-team is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "m365_previous_campaigns",
    requiresMarker: "0167_m365_previous_campaigns",
    label: "Microsoft 365: move old campaigns into zz Previous Campaigns",
    description:
      "Luke, Q490 to Q499, 15 Dec 2026. On: every morning (GET /api/cron/m365-previous-campaigns, 19:30 UTC) AV looks at the linked campaigns of the clients the rule is turned on for (Admin > M365 reconciliation; Boss first). A campaign that is cancelled, or whose published end date is more than 6 months ago, has its folder moved into zz Previous Campaigns / FY<yy> (FY of the start date, same folder name) and its channel archived (read only, posts kept). AV makes the zz Previous Campaigns channel and the FY folder when missing. The campaign's Open folder button follows the folder; the campaign page shows Moved and a Move back button. Private or shared channels, two channels for one campaign, a folder name already taken and campaigns with no channel are skipped and listed. Nothing is deleted. Needs the provisioning certificate (Sites.Selected write, Channel.Create, ChannelSettings.ReadWrite.All). Off: the cron does nothing and the admin and campaign controls are hidden (their routes are 404).",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "m365_client_general_check",
    requiresMarker: "0167_m365_previous_campaigns",
    label: "Microsoft 365: check a client's General folders",
    description:
      "Luke, Q499, 15 Dec 2026. On: the client hub shows how many of the standard General folders the client's General channel folder has (01. Client Presentations to 07. Admin, and 99. Archive; editable on Admin > M365 reconciliation). Missing ones are listed; AV adds only the ones a person ticks and presses Add. The client's own extra folders are never renamed, moved or removed. Off: nothing shows and GET/POST /api/admin/m365-links/client-general is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_helpers",
    label: "Ava: decision helpers",
    description:
      "Ava gets read-only decision helpers: get_pacing_attention (lines behind and over-pacing, from the Pacing Overview) and get_my_data_quality_items (a person's open Data quality items; needs data_quality_queue on), get_month_end_status (what Send to accounts would send, what is held above plan and why; never sends), and get_my_priorities (those three together). Each answer lists its evidence: the figure, the app function it came from, the date and a link. Never on /tasks. Off: Ava has none of these tools.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_mail_drafts",
    label: "Ava: Outlook drafts",
    description:
      "Ava can write an email for you to send. Nothing is saved until you press Save draft in Outlook on the card in the chat; the draft then goes to your own Outlook Drafts through your Microsoft 365 connection in Tasks (Mail.ReadWrite), and you send it from Outlook. Ava never sends mail. Never in a chat that read captured text, never on /tasks. Needs Microsoft 365 in Tasks (codex_m365), the Mail.ReadWrite permission on the Entra app, and migration 0131. Off: Ava can't draft emails.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_m365"],
    requiresMarker: "0131_ava_action_log",
  },
  {
    key: "ava_plan_drafts",
    label: "Ava: draft a plan from an instruction",
    description:
      "On Create a media plan, Ava turns a plain instruction (client, dates, a budget per channel, fees in or out) into an outline card. Nothing is saved. Fill form on the card sets the client, dates, campaign budget (only when the budgets include fees), the channel switches, a target per channel and digital lines (search, social, programmatic, digital display, video, audio and BVOD) (a burst per month); the person checks them, adds the other lines and presses Save draft. With it on, publisher schedules can also be PDFs (text or scanned). Ava uses an earlier plan's rates only when asked and never guesses a rate. Never in a chat that read captured text. Off: Ava can't draft plans.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_plan_edits",
    label: "Ava: edit a plan's lines from an instruction",
    description:
      "On a plan's create and edit pages, Ava turns a plain instruction (\"push social out to the end of August\", \"make March search $12k\", \"move $2k from search to social in May\", \"set social to CPM at $8.50\") into an edit card with each month before and after. It edits digital lines only (search, social, programmatic, digital display, video, audio and BVOD): a month's budget, a move between months or lines, a line's end by whole months, a burst's dates, the buy type and a rate you give. Nothing changes until you press Apply; the form then works out fees and deliverables and you press Save. Months already invoiced are refused (edit those by hand). Never in a chat that read captured text. Off: Ava can't edit plan lines.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_inbox_scan",
    label: "Ava: my list from mail, Teams and calendar",
    description:
      "Tasks > Inbox and the dashboard show \"My list\": your open tasks, meeting suggestions for you, lines and bursts on published plans starting within 10 working days, and suggestions Ava reads from your own Outlook Inbox and Sent, Teams chats (last 3 working days) and calendar (today to 5 working days ahead), in Today, This week and Later. For the 14 days from Luke's first reading only Luke sees it (Q105); then every staff member with Tasks. Each person starts their own reading once with \"Read my mail and Teams\"; after that it refreshes on their first visit of the day, or Refresh. Read only, with the person's own Microsoft sign-in; only a title, a short note and the link are kept, and suggestions nobody accepts are deleted after 14 days. Accept makes a task; Dismiss hides it. On /tasks Ava's chat can read the list while the server taint record (ava_taint_record) is on, which locks saving for the rest of that chat. Needs Microsoft 365 in Tasks (codex_m365), Chat.Read and Calendars.Read on the Entra app, and migration 0137. On by default (reads off until 0137 is run). Off: no My list and no reading.",
    area: "platform",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_m365"],
    requiresMarker: "0137_ava_inbox_suggestions",
  },
  {
    key: "ava_taint_record",
    label: "Ava: server taint record",
    description:
      "The server keeps its own record of Ava chats that read captured text (mail, Teams, meeting notes): each reply in such a chat is stored as a hash against you and the chat. A later turn in that chat is read only even if the browser drops its marker and notice, and so is a new chat that carries those replies (40 characters or more, last 30 days). Stores no reply text; rows go after 90 days. Needs migration 0132. Off: taint rides only on the browser's marker and notice, as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requiresMarker: "0132_ava_taint_records",
  },
  {
    key: "ava_home_brief",
    label: "Ava: my day on the dashboard",
    description:
      "The dashboard opens with \"My day\" for the signed-in staff member: their open tasks due within 7 days (overdue first), their open Data quality items, and month end (invoices ready, held above plan). Read only, from the app's own data through get_my_priorities; no AI call. \"Ask Ava\" opens the chat with the same question. Needs ava_helpers. Off: the dashboard has no My day row.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["ava_helpers"],
  },
  {
    key: "ava_task_proposals",
    label: "Ava: propose tasks",
    description:
      "Ava can propose a Tasks item (title, client, plan, due date, assignee). Nothing is created until you press Create on the card in the chat; then the task is made through Tasks with you as creator, source ava, and logged in ava_action_log. Never in a chat that read captured text, never on /tasks. Needs Tasks (codex_v2) and migration 0131. Off: Ava can't propose tasks.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
    requiresMarker: "0131_ava_action_log",
  },
  {
    key: "ava_panel",
    label: "Ava: docked panel",
    description:
      "Ava opens as a panel docked to the right edge, from an Ask Ava button in the header or by typing a question into the command palette (Ctrl K, then \"Ask Ava\"). The panel remembers whether it was open, per browser. The floating bubble goes. Admins only, like Ava. Off: the floating bubble.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ava_streaming",
    label: "Ava: live reply, steps and Stop",
    description:
      "Ava's chat shows one status line per tool as it runs (\"Using pacing attention\"), the reply as it is written, and a Stop button for the whole turn. A conversation that has read captured text gets no live text: its reply is cleaned and shown whole. A tool already running when Stop is pressed finishes. Off: the chat waits for the whole reply with no steps or Stop.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "codex_v2",
    label: "Tasks (Codex)",
    description:
      "The Postgres Codex task module at /tasks, its API and the recurring task run. Until this switch is saved it reads the CODEX_V2 env var: press Save current values on production to keep today's value as a switch.",
    area: "platform",
    defaultOn: false,
    envName: "CODEX_V2",
    envParse: "on_only",
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "codex_roster_aliases",
    label: "Tasks: find people by email alias",
    description:
      "Tasks (Codex) finds a person by any of their email aliases as well as their main email (F16, C-193). On: quick-add @mentions match an alias (@alex, alex@); saving a task, a bulk edit or Ask for help with an alias stores that person's main email and name; an address two people share (samantha@ today) is refused with both names and assigns no one. An address no one holds saves as before. Private projects count an alias login, or a member added by an alias, as that person's main email, and members and owners are stored by main email (B42fix). The bell, its unread count, mark read and the email digest switch treat an alias login as that person (B43). Fix the roster first on the Team tab: a shared alias, and Josh Plumridge's own address as an alias. Needs Tasks (Codex) on. Off: only main emails match, as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "roster_rules",
    label: "Team list rules",
    description:
      "Every team list write (Team tab add and edit, the Auth0 login and the Auth0 sync) checks four rules (S18, B53): every person has one primary email address; a name never holds an email address; an address, primary or alias, belongs to one person across the whole list, inactive people included; everyone gets an initials alias (Samantha Murphy gets sm@ at her primary's domain). A save that breaks a rule is refused with a plain message naming the field; the Auth0 login and sync skip that row and log it. The initials alias is added on save when no one holds it. When someone holds it, or two people have the same initials, the Team tab lists the clash and asks for an alias added by hand (never one of two). The Team tab edit gains an aliases field. Before turning on: run the B53 alias script and rename the people whose name is an email on the Team tab (the SELECT lists them), then apply 0119. It can't be turned on until 0119 has run. Off: the Team tab only refuses an alias another active person holds, as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requiresMarker: "0119_team_members_roster_rules",
  },
  {
    key: "codex_search",
    label: "Tasks: search",
    description:
      "A Search button on Tasks (Codex) finds tasks by title, MBA, description and comments, meeting action items waiting in the Inbox, and meetings by title and summary (F8). Staff see what the lists show, internal meetings included (decision 52); Ava never reads it. Works before migration 0116; 0116 adds the meeting summary index that keeps it fast. Needs Tasks (Codex) on. Off: no Search button and GET /api/codex/search is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_saved_views",
    requiresMarker: "0117_codex_saved_views",
    label: "Tasks: saved views",
    description:
      "Tasks (Codex) list and board get a Views menu: save the current filters and layout as a named view, share it with staff, pick a view, rename or delete your own (F8). A view opens by link (/tasks?view=<id>); view=list and view=board still set the layout. Needs migration 0117 (codex_saved_views): until it runs this switch reads off and can't be turned on. Needs Tasks (Codex) on. Off: no Views menu and /api/codex/saved-views is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_links",
    requiresMarker: "0127_codex_links",
    label: "Tasks: links to clients, MBAs and plans",
    description:
      "Codex roadmap phase 1: a task links to the clients, MBAs, plan lines, billing records, meetings, other tasks and web links it is about, and each of those can list the tasks linked to it (GET /api/codex/links). Links are checked when added (the target must exist and, for a task, be one you can see) and every add and remove is in the task's activity. Needs migration 0127 (codex_links): until it runs this switch reads off and can't be turned on. Needs Tasks (Codex) on. Off: /api/codex/tasks/<id>/links and /api/codex/links are 404 and nothing reads the table.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_m365",
    requiresMarker: "0128_codex_m365",
    label: "Tasks: Microsoft 365 (email, files, Teams links)",
    description:
      "Codex roadmap phase 2: each person connects their own Microsoft 365 account once (delegated sign-in on the AssembledView Codex M365 Entra app, env CODEX_M365_CLIENT_ID and CODEX_M365_CLIENT_SECRET) and can then link an email, a SharePoint or OneDrive file or a Teams message to a task. Email previews show only to their owner. The refresh token is stored encrypted (key from APP_SIGNING_SECRET); Disconnect deletes it. Needs migration 0128 (codex_m365_connections): until it runs this switch reads off and can't be turned on. Needs Tasks (Codex) and task links on. Off: no Connect button and every /api/codex/m365 route is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2", "codex_links"],
  },
  {
    key: "codex_notes",
    requiresMarker: "0129_codex_notes",
    label: "Tasks: notes, decisions and client threads",
    description:
      "Codex roadmap phase 3: on each client and MBA work view, notes and briefs (markdown with a preview, one editor at a time, every save kept as a version, three templates), decisions (question, options, choice, who, why and when; never edited, a later decision supersedes one) and one discussion thread per client and MBA with @mentions and follow. Needs migration 0129: until it runs this switch reads off and can't be turned on. Needs Tasks (Codex), task links and work views on. Off: no sections and every /api/codex/notes, /api/codex/decisions and /api/codex/threads route is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2", "codex_links", "codex_work_views"],
  },
  {
    key: "codex_search_all",
    requiresMarker: "0133_codex_phase4",
    label: "Tasks: one search (Ctrl K finds everything)",
    description:
      "Codex roadmap phase 4: Ctrl K in Tasks also finds clients, MBAs and plans by number and name, billing records (admins only, as billing is today) and SharePoint files for people who connected Microsoft 365 (their own sign-in, so only files they can open). Notes, decisions and threads are searched through the full-text indexes of migration 0133: until it runs this switch reads off and can't be turned on. Needs Tasks (Codex), Codex search and notes on. Off: search is as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2", "codex_search", "codex_notes"],
  },
  {
    key: "codex_ava_memory",
    label: "AVA: reads Codex notes and decisions",
    description:
      "Codex roadmap phase 4: AVA gets a read tool for one client and its MBAs: the decisions in force, note titles (a body on request) and the open tasks the person may see. Notes can hold pasted client email, so reading them counts as untrusted text and switches off AVA's write tools for the rest of that chat. Needs Tasks (Codex) and notes on. Off: AVA has no such tool.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2", "codex_notes"],
  },
  {
    key: "codex_ava_drafts",
    requiresMarker: "0133_codex_phase4",
    label: "Tasks: Ask AVA for a draft",
    description:
      "Codex roadmap phase 4: an Ask AVA button on a task. AVA reads the task, its links and the figures behind them with its read tools only and writes a draft update. Only the person who asked sees the draft until they press Post (it becomes their comment) or Discard. Nothing else is written. Each call is counted toward the monthly AVA cap for Codex (A$150, shown on this page). Needs migration 0133: until it runs this switch reads off and can't be turned on. Needs Tasks (Codex) on. Off: no button and the draft route is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_routines",
    requiresMarker: "0133_codex_phase4",
    label: "Tasks: Monday client brief",
    description:
      "Codex roadmap phase 4: every Monday at 08:30 Melbourne time each client with thread followers gets a brief: what changed last week (notes, decisions, closed tasks), what is due this week and pacing alerts, with a three-line AVA summary on top while the monthly AVA cap for Codex is not reached. It goes to the people who follow that client's thread, as a bell item and in the email digest. Needs migration 0133: until it runs this switch reads off and can't be turned on. Needs Tasks (Codex), notes and Tasks notifications on. Off: the cron does nothing.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2", "codex_notes", "codex_notifications"],
  },
  {
    key: "codex_onboarding",
    label: "Tasks: first-run tour",
    description:
      "Codex roadmap phase 5: the first time someone opens Tasks, a four-step tour shows quick add, the filters, the tabs and the bell and search. Each person can skip it, and it does not come back on that browser. The same steps are in the Help panel for Tasks when in-app help is on. Needs Tasks (Codex). Off: no tour.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_phone_layout",
    label: "Tasks: phone layout",
    description:
      "Codex roadmap phase 5 (phone browser only, no app): on a screen under 768 px wide the task list shows the title, status, due date and menu, and a task opens full screen. Needs Tasks (Codex). Off: the same layout as a computer.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_inbox_v2",
    label: "Tasks: For you inbox",
    description:
      "Codex roadmap phase 1: a For you list at the top of the Tasks Inbox with AVA suggestions, your unread notifications (when Tasks notifications are on) and the open meeting actions assigned to you, newest first, run from the keyboard: j and k move, Enter opens, e marks a notification read or completes a meeting action (with Undo), a accepts and x dismisses a suggestion. It reads and acts only through the existing routes. Needs Tasks (Codex) on. Off: the Inbox is as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_work_views",
    label: "Tasks: client and MBA work view",
    description:
      "Codex roadmap phase 1: when the Tasks list is filtered to one client or one MBA, a card above it shows that client's or MBA's recent meetings with their open actions, its plans live now or next with open task counts, and (with task links on) the tasks linked to it. Read only; counts only tasks you can see (GET /api/codex/work). Needs Tasks (Codex) on. Off: no card and the route is 404.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_triage",
    label: "Tasks: triage meeting actions",
    description:
      "Codex roadmap phase 1: a Triage view on Tasks for open meeting actions (tasks AVA made from Fireflies meetings), grouped by person and meeting. Select the ones with no activity for N days (the count shows first), then close, reassign or set the MBA in bulk through the bulk route; each meeting suggests the client's plans that were live on the meeting date, applied only when someone picks one. Setting the MBA refuses any task for another client. Needs Tasks (Codex) on. Off: no Triage view, /api/codex/triage is 404 and the bulk route refuses mba_number.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_projects",
    requiresMarker: "0118_codex_s1_projects",
    label: "Tasks: projects and sections",
    description:
      "Codex projects (S1, B38 and B39): a Projects tab on Tasks (list, create) and a board per project at /tasks/projects/<id> whose columns are the project's sections (drag between sections changes the section and status, a done section completes the task; drag within a section reorders; section menu to add, rename, move, collapse, set status and delete when empty; inline add; bulk paste up to 200 lines; hide or show completed). Also: a status change from the Tasks list, bulk edit or Tasks board on a task in a project moves it to the matching section, or is refused (409) when the project has no section with that status. B40: a List view per project (grouped by section, tasks without one in a No section group; sort and filter by assignee, due, priority and each field; saved views per project); task detail for project tasks (section, start date, assigned by set by the server, ASAP priority (on Tasks it sorts above High and is a filter), milestone, subtasks with their own assignee and dates, never a board card); custom single-select and multi-select (tags) fields per project with values on tasks, chips on cards (show or hide per project) and a settings panel. API under /api/codex/projects. Needs migration 0118 (codex_s1_projects): until it runs this switch, and every switch that needs it, reads off and can't be turned on. B42: a Workload tab on Tasks (open tasks per person by week due, overdue, later and no due date; only tasks you can see). Private projects (B42): once 0118 is applied their tasks show only to the owner, creator and members on every Tasks surface (list, counts, search, task detail, bulk, saved views, Inbox, Team tab) and are left out of read-only panels outside Tasks, with this switch on or off. Needs Tasks (Codex) on. Off: no Projects tab, project boards say projects are off, every /api/codex/projects route is 404, PATCH and bulk behave as before, and nothing reads the new tables. Once 0118 is applied some task paths read the new columns switch or not: a subtask is never treated as a help child (Waiting on, done, reopen, delete), deleting a task deletes its subtasks, and Tasks cards and rows say \"Subtask of\" for a subtask. Before 0118 none of them reads anything new.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "codex_notifications",
    label: "Tasks: notifications",
    description:
      "Codex notifications (B41, plan 5.3): a bell in the header of every Tasks page (Tasks, task detail, project boards and lists) with the unread count, a panel of recent notifications, mark one or all read and a link to the task; notifications for assigned, reassigned, unassigned, mentioned, comment on a task you follow, due date changed, attachment added, added as follower and completed, never for your own action, only for active people on the team list and, on a private project, only for people who can see it; a daily cron at 08:30 Melbourne (vercel.json 30 21,22 * * * UTC, the run in the Melbourne 08:00 hour acts) that adds due tomorrow and overdue notifications and sends one email digest per person of their unread notifications since the last digest (SendGrid, the pacing digest's sender), never in quiet hours (18:00 to 08:00 Melbourne), with a per-person off switch in the bell panel. Needs Tasks: projects and sections on (comments with mentions, followers and attachments live there), and so migration 0118. Teams messages come after go-live. Off: no bell, no notifications written, the cron does nothing.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_projects"],
  },
  {
    key: "codex_progress_field",
    label: "Tasks: project progress field",
    description:
      "Codex progress field (B42, plan 4.2, the SEO rule): in a project's Fields settings the owner or any staff member who can see the project links one single-select field that has a done option as the project's progress field. Then completing a task in that project (from any path: the board, Mark complete, the Tasks list, bulk, Ask for help or the relabel auto-close) sets that field to the done option, and setting the field to the done option completes the task (it moves to the project's first done section). Linking the field, or changing the linked field's done option, also sets it to the done option on the project's tasks already done (B43, B43fix); saving the same link again changes nothing. A save that sends a status and the field disagreeing (done with another option or a cleared field, or an open status with the done option) is refused with 409 progress_conflict and nothing changes. One fixed behaviour, not a rules engine. A removed option never counts; a field with no done option, or a deleted field, does nothing. Needs Tasks: projects and sections on, and so migration 0118. A link saved while this switch was off set nothing on done tasks: after turning it on, link the field again (or change its done option) once to set it on tasks already done. Off: no Progress field setting, the link answers 404, and an existing link does nothing (tasks complete and fields change as before).",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_projects"],
  },
  {
    key: "codex_my_work",
    label: "Tasks: My Work tabs",
    description:
      "Codex My Work (B42, plan 3.2): three tabs above the Tasks list and board: Assigned to me, Assigned by me (tasks you gave someone else, recorded from B40) and Following (tasks you follow: the creator and assignee unless they unfollowed, and anyone who followed). Board grouped by status or list, with the usual filters, and saved views keep the tab. Private projects stay private (only tasks you can see). Needs Tasks: projects and sections on, and so migration 0118. Off: no tabs; My Tasks works as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_projects"],
  },
  {
    key: "codex_contained_writes",
    label: "Tasks: write tasks only in Tasks",
    description:
      "Codex containment (C-200, decision 3 B): pages outside Tasks stop writing tasks and link into Tasks instead. Pacing campaign detail: Ask for help becomes an Ask for help in Tasks link that opens Tasks with Ask for help on the campaign's task (or, with no task on that MBA, a new task) filled in from the campaign. Scenario planner: Create Codex task becomes New task in Tasks (filled in from the scenario) and Open in Tasks, with the campaign's tasks listed read only (only tasks you can see; private project tasks stay hidden). Creative admin landing: Create Codex task becomes New task in Tasks, filled in from the client and campaign. Tasks reads the link's details (title, description, client, MBA, category) only with this switch on: it checks each one, leaves out an unknown client or MBA with a note, and never saves on load (the person still presses Save or Send). The link stays short enough to open (about 1,800 characters): a long change list, as a big scenario makes, keeps the lines that fit and ends with a List shortened line that says where to see the rest (C-272). The relabel writers stay (server side, they record system:relabel). Needs Tasks (Codex) on. Off: each page keeps its own dialog and writes as before, and Tasks ignores the link details.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["codex_v2"],
  },
  {
    key: "unmapped_delivery",
    label: "Unmapped delivery",
    description:
      "Pacing > Relabels > Unmapped lists the last 30 days of platform delivery (Meta, TikTok, Reddit, Google, Microsoft, programmatic, CM360) that attaches to no published line, with what to do about each. Admins only. Off: the tab shows CM360 placements only.",
    area: "planning",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "meta_settings_check",
    label: "Meta settings check",
    description:
      "Meta ad builder phase 0 (Luke, Q300, 14 Dec 2026). On: the plan's trafficking page shows a Meta settings check card. Pressing Check Meta now reads, live from the Meta Marketing API, the campaigns, ad sets and ads in the client's Meta ad accounts (Client > Platform accounts, Meta ads) whose names carry the plan's MBA, and everything under those campaigns. It lists what differs from Assembled defaults: creative enhancements switched on, placements beyond Facebook and Instagram, Advantage audience on, travelling-in locations, mixed attribution settings, ad sets with no line id, ad links with no UTMs, and an account currency that is not AUD. Read only: nothing is saved and nothing is written to Meta. Admins only, never clients. Needs the server secret META_SYSTEM_USER_TOKEN (a system user of the Assembled Media business with ads_read); the card shows only once it is set, so the switch is on by default. Off: no card, and the route is 404.",
    area: "planning",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "unmatched_delivery_queue",
    label: "Unmatched delivery queue",
    description:
      "S5. Pacing > Relabels > Unmapped shows how many days each entity has had delivery with no plan line, and after 3 days a Copy supplier note button: a draft asking the supplier or trader to put the plan line id in the platform name. Nothing is sent from the app. The pacing digest (Tue and Fri 09:30 AEDT, 08:30 AEST) gets an Unmatched delivery section: entities, spend, how many are 3 days or older, and a link to the queue. It adds one 30-day read of the three pacing facts to the digest cron, fails soft to \"not available\" and stops after 45 seconds. The client alias tick on relabel apply has its own switch (Client alias on relabel). The daily Data quality sweep turns the queue's rows into Data quality items whether this is on or off (D4 A, Luke 30 Nov 2026: Data quality is the one inbox). Needs Unmapped delivery on. Off: no age column, no note, no digest section, no alias tick.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["unmapped_delivery"],
  },
  {
    key: "client_alias_on_relabel",
    label: "Client alias on relabel",
    description:
      "S5b and S5c. Relabels > New relabel preview offers a \"Save as a client alias\" tick. On apply it saves the entity's supplier campaign name as a naming alias of the target plan's client, read by Fireflies meeting title matching and the Match tab. Only a name of 8 or more characters with a digit or a separator is accepted, and never one that, ignoring case and punctuation, overlaps another client's name or alias, or that had delivery on another client's plan in the last 30 days (that check stops after 10 seconds; a failed or late read refuses the save). Delivery being moved away from another client's plan is refused the same way. A generic name that clashes with nothing (such as Always-On) can still be saved, so a planner ticks it knowingly. Needs Unmatched delivery queue on. Off: no tick, and a save flag sent to apply is ignored.",
    area: "planning",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
    requires: ["unmatched_delivery_queue"],
  },
  {
    key: "data_quality_queue",
    requiresMarker: "0123_data_quality_items",
    label: "Data quality queue",
    description:
      "S17. One queue of data problems, each with the plan, the line, the rule broken and a link to the fix, assigned to the plan owner: the client's finance owner, else whoever last published the plan, else unassigned. The daily relabel-drift cron (07:15 Melbourne) writes items for publish validation problems on published versions (no publisher, burst dates, overlaps, package with no quantity, reversed plan dates) and for relabel drift. The same run reads the Relabels > Unmapped queue (S5b; D4 A, whatever Unmatched delivery queue says) and writes one item per plan and line where the suggestion names them, else per campaign, owned by the plan owner, or by the ops list (Luke) when no plan is named; an item for one entity with a relabel suggestion opens Relabels > New filled in. If that warehouse read fails, its open items are left as they are. A problem the next run no longer finds is resolved by itself. Staff see the queue at /data-quality (admins only; clients never), filter it, and resolve or dismiss items with a reason. The pacing digest (Tue and Fri 09:30 AEDT) gets a Data quality section: open items by owner, overdue (open more than 3 days) first, with a link. Needs migration 0123 (data_quality_items): until it runs this switch reads off and can't be turned on. Off: nothing is written, no screen, no digest section. Stored items stay.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "data_quality_owner_emails",
    requires: ["data_quality_queue"],
    label: "Data quality: owner emails",
    description:
      "S17 Q1. On Monday mornings (the 07:15 Melbourne relabel-drift run) each plan owner with overdue Data quality items gets one email listing them, oldest first, with a link to each fix when APP_BASE_URL is set. Unassigned items are not emailed; they stay on the queue and the digest. One send per week (recorded in report_digest_sends). Off: no owner emails, the queue and digest as before.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "data_quality_plan_list",
    requires: ["data_quality_queue"],
    label: "Data quality: plan problems list",
    description:
      "The plan problems list (the old Data quality queue) at /data-quality/queue: publish problems, started but still Planned, relabel drift and unmatched delivery as items with Resolve and Dismiss, plus its home card (My data quality items), the pacing digest's Data quality section, owner emails and Ava's get_my_data_quality_items. Luke, 15 Dec (Q521): not wanted at the moment, so off by default and Data quality is Sources only. Off: /data-quality/queue opens Sources, and none of those show or send. The 07:15 sweep still records items, so the list is current when it is turned back on.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "line_tracking_type",
    label: "Tracking type per line",
    description:
      "S7. Each line card in both plan editors gets a Tracking control: Tracked (platform or ad server data), Supplier reported (a supplier file), Assumed (even spend from the plan) or Not tracked. It starts on the line's default, which is what pacing reads for it today: a programmatic line from a supplier-file source (Channel Factory, Vistar, Broadsign) or a Channel Factory Digital Video line is Supplier reported, a digital line with No Ad Serving and no delivery source is Assumed, otherwise the channel's default (lib/delivery/trackingType.ts). Picking the default stores nothing; any other pick is saved in the line's attrs and stays until the planner picks the default, so lines nobody set save exactly as before. Pacing does not read it yet: the next batch makes each line read only the delivery its tracking type allows. Nothing needs to be true first. Off: no control; saved choices are kept.",
    area: "planning",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "pacing_digest_data_checks",
    label: "Pacing digest data checks",
    description:
      "The pacing digest email (Tue and Fri 09:30 AEDT, 08:30 AEST; vercel.json 30 22 * * 1,4 UTC) gets a Data checks section (C-180). Two counts: rows in MART.VW_PACING_FACT_CM360_DRIFT, where PACING_FACT differs from CM360 (split into rows inside the 14-day refresh window, which the morning refresh rewrites, and rows outside it, which never fix themselves; up to 10 of those are listed), and channel and platform id keys with more than one active LINE_ITEM_LABEL_MAP row. Each check fails soft: until the CD1 migration creates the drift view, or if a query fails, or the switch read and checks are still running 45 seconds after they start (one deadline for all of them), the line says \"check not available\" and the digest still sends. Adds two or three Snowflake reads to the digest cron (the third lists the out-of-window drift rows, only when there are any). Off: no section, no reads.",
    area: "reporting",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "relabel_map_one_active_guard",
    label: "Relabels refuse a second active label map row",
    description:
      "Pacing > Relabels apply and revert (C-180). Every apply and revert already keeps one active LINE_ITEM_LABEL_MAP row per channel and platform id: apply deactivates the key's rows before it inserts, and revert restores the prior row as one new row only when nothing else is active for the key. Both then count the key's active rows in the same transaction. More than one means another change landed at the same moment. On: the apply or revert rolls back and says so (409, \"Reload and try again\"); nothing is written. Off: the count is logged (relabel_label_map_second_active_row) and the write commits, as before. Nothing needs to be true first.",
    area: "planning",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "view_as",
    label: "View as client",
    description: "Admins can view the app as a client (read only, audited). Also needs a signing secret.",
    area: "platform",
    defaultOn: false,
    envName: "VIEW_AS_ENABLED",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "admin",
    source: "vercel",
    owner: "Luke",
    vercelReason: "Read in middleware on every request, which can't query the database. Change it in Vercel.",
  },
  {
    key: "security_headers",
    label: "Security headers",
    description:
      "Sends the baseline security headers (HSTS, nosniff, referrer policy, same-origin framing, permissions policy) and the content security policy in report-only mode, with violations logged by /api/csp-report. Check first that Vercel does not already send them (docs/brain/SECURITY-HEADERS.md).",
    area: "platform",
    defaultOn: false,
    envName: "SECURITY_HEADERS",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "admin",
    source: "vercel",
    owner: "Luke",
    vercelReason: "Read in middleware on every request, which can't query the database. Change it in Vercel and redeploy.",
  },
  {
    key: "csp_enforce",
    label: "Enforce the content security policy",
    description:
      "Moves the same policy from report-only to enforced: the browser blocks what it would only have reported. Turn on after two weeks of clean reports. Needs Security headers on.",
    area: "platform",
    defaultOn: false,
    envName: "CSP_ENFORCE",
    envParse: "on_1_true",
    clientVisible: false,
    toggleRole: "admin",
    source: "vercel",
    owner: "Luke",
    requires: ["security_headers"],
    vercelReason: "Read in middleware on every request, which can't query the database. Change it in Vercel and redeploy.",
  },
  {
    key: "in_app_help",
    label: "In-app help",
    description:
      "A Help button in the top bar opens a side panel for the page: what it is for, the steps, tips and links (lib/help/topics.ts). Steps that name a part of the page offer Show me. A few fields get a ? tip. Clients see it on their dashboards. Off: no button, no tips. Nothing needs to be true first.",
    area: "platform",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "site_watch",
    requiresMarker: "0122_site_watch",
    label: "Roz (Site Watch)",
    description:
      "Roz, the Site Watch tool: a daily scan of each client website at 6am Melbourne (Site Watch brief, gates D1 to D9). On: client websites are added as sites once (one site per website, owned by the lowest client id that has it), every enabled site is scanned by plain HTTP (robots.txt, sitemap, up to its page limit), changes are stored with before, after, category and severity, a Critical change emails the ops list (OPS_EMAIL_TO, Luke by default), and scans and changes older than 90 days are deleted. Needs migration 0122 (site_watch): until it runs this switch reads off and can't be turned on. Off: the crons skip and nothing is fetched or written. Stored scans and changes stay.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "new_business",
    requiresMarker: "0162_opportunities",
    label: "New business",
    description:
      "NB1 (Q360-369, Luke 14 Dec 2026). The New business section in the sidebar, above Plan: New business home (open pipeline, won this financial year, next steps due, New Business channels not yet in AV) and Opportunities (board by Lead, RFP and Pitch, a table with CSV, each opportunity's page). An opportunity's value is expected total billing, ex GST. Making one makes its channel in the New Business Team (/sites/NewBusiness) with six pitch folders, on the AssembledView Provisioning certificate; NDA prospects get a private channel and no folders. With Codex projects on it also makes a pitch project with five starter tasks. Never renames, moves or deletes anything in Microsoft 365. Admins only. Needs migration 0162 (opportunities): until it runs this switch reads off and can't be turned on. Off: the section, pages and routes are hidden. Stored opportunities stay.",
    area: "platform",
    defaultOn: true,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "wall_screen",
    requiresMarker: "0135_wall_screen",
    label: "Wall screen",
    description:
      "The office wall screen (wall screen discovery D1 to D6). On: every 15 minutes from 6am to 8pm Melbourne a cron builds one snapshot of live and upcoming campaigns, clients, publishers on live plans and the latest pacing counts, with client names and no dollar amounts. The screen opens at /screen/<link> through a signed, revocable device link made on Admin > Wall screen links, with no sign-in. Needs migration 0155 (wall_screen): until it runs this switch reads off and can't be turned on. Off: the cron skips, links stop opening and the feed returns 404. Stored snapshots and links stay.",
    area: "platform",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "one_net_media",
    label: "One net media formula",
    description:
      "Net media from a fee-inclusive budget comes from computeBurstAmounts (deliveryMediaAmount) everywhere (C-391, C-393): netFromGross (pacing expected, direct digital estimated spend, planned deliverables in the plan editor) and the line totalMedia a channel saves. Stored cents: 0 moves on live data. Some figures move by a float bit, and screens format the raw float (formatMoney, C-420), so on a cent-edge budget a screen can show a cent more or less, towards the computeBurstAmounts value (10.50 at 7% shows $9.77, not $9.76). A bonus or package inclusions line saves totalMedia 0, not its budget, so it adds no spend to a KPI spend blend (Television package inclusions keep their entered budget, so they move). Stored totalMedia changes only when a plan is saved again. Server planned deliverables (computeCampaignFinancials on save and in documents, the Excel export) follow it too (C-417): a count at an exact half moves by one, with the ad serving priced on it. The stored portfolio snapshot shows a toggle only after its next cron build. Off: the old float order, as before. Nothing needs to be true first.",
    area: "finance",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "fireflies_anchor_name_words",
    label: "Fireflies title words from group anchor only",
    description:
      "C-434. Fireflies matches a meeting title to a client on its full name, MBA identifier, aliases and each name word of 3 or more letters. On: in a client group (same MBA identifier), only the anchor client adds single name words; other members add their full name only, so words such as \"self\", \"run\", \"campaigns\" or \"engineering\" from a sub-client name no longer attribute a meeting. The relabel client alias rule reads the same phrases, so it stops refusing a name over those words too. Changes which meetings the sync attributes by title from then on. Off: every member adds its name words, as before. Nothing needs to be true first.",
    area: "clients",
    defaultOn: true,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "pacing_reads_tracking_type",
    label: "Pacing reads each line's tracking type",
    description:
      "S7 part 2 (C-390). A line's own tracking type (set with Tracking type per line) decides what pacing reads for it: Assumed paces on its plan (even spend to date) and its platform or ad server rows are left out; Not tracked has no delivered spend, no expected spend and no line card, so it is never behind; Tracked or Supplier reported is never assumed and reads the rows its channel reads (an offline line with no rows shows no data). A line with no choice of its own resolves to its default, which is what pacing reads today, so it does not move. Reaches the five channel composers, the portfolio, campaign detail, the delivery snapshot and client dashboards, the digest and Ava (they read those), and the nightly Snowflake line snapshot (assume_spend). Live (29 Nov 2026): no line has a choice of its own, so nothing moves until a planner picks one. Off: every reader acts as before.",
    area: "reporting",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "pacing_paced_lines_basis",
    label: "Pacing percent on paced lines only",
    description:
      "S8 (Luke: paced lines only). The portfolio card and campaign detail count delivered, expected and budget over the same lines: the channels that report spend (platform, ad server, supplier, fixed cost or assumed). Expected is the sum of those channels' expected to date, so a channel with no reader (an ATL line with no data, influencers, production) and a Not tracked line's plan (with Pacing reads each line's tracking type) no longer pull the percent down. The card reads \"$X of $Y paced\" with the plan budget beside it, and the detail header shows both. A campaign with no delivery schedule keeps the whole-campaign expected (there is no per-channel split to scope it). The client dashboard strip, Ava's delivery snapshot and the campaign report still use the whole-campaign expected (next batch, C-443). The stored portfolio snapshot changes at its next cron build. Off: whole-campaign expected and the plan budget, as before.",
    area: "reporting",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "ad_serving_current_burst_pace",
    label: "Ad serving line pace on the current burst",
    description:
      "C-187 (2). An ad serving line card with more than one burst paces on its current burst: the burst holding the view day, between bursts the last finished burst, before the first burst the first. Target and expected come from that burst, and delivery counts only days inside its dates. A split-year flight with a gap (TRWICO001, 15 Oct 2026 to 30 Apr 2027) no longer reads Over-pacing against a straight line over the whole flight. The Current burst row uses the same figures. Time elapsed stays the whole line. Ad serving tab cards and the campaign detail cards only; tables, overview counts and the digest are unchanged. Off: the line paces on its whole flight, as before. Nothing needs to be true first. Pacing rows are cached, so a change shows when the cache refreshes (up to 4 hours).",
    area: "reporting",
    defaultOn: false,
    clientVisible: false,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
  {
    key: "scope_ava_drafting",
    label: "AVA drafts scopes of work",
    description:
      "Q219/Q220. On the Create scope page, a Brief step lets a person write a few lines and press Draft with AVA. AVA reads the type's template, the client brain and the client's past scopes, and drafts every section and the fee lines. Fees come only from the template or a dollar figure in the brief; anything else is set to $0. The draft fills the form only when the person presses Fill form, each drafted section is tagged until someone marks it Looks right or edits it, and Save waits for that. Each section also has Ask AVA to change this. AVA never saves or sends. Off: the Brief step says drafting is off, and the template text works as before. Nothing needs to be true first. Calls Claude, so each draft has a small cost.",
    area: "clients",
    defaultOn: false,
    clientVisible: true,
    toggleRole: "admin",
    source: "switch",
    owner: "Luke",
  },
] as const satisfies readonly FeatureDefinition[]

export type FeatureKey = (typeof FEATURE_DEFINITIONS)[number]["key"]

export type ClientFeatureKey = Extract<(typeof FEATURE_DEFINITIONS)[number], { clientVisible: true }>["key"]

export const FEATURE_KEYS: readonly FeatureKey[] = FEATURE_DEFINITIONS.map((d) => d.key)

export const CLIENT_FEATURE_KEYS = FEATURE_DEFINITIONS.filter((d) => d.clientVisible).map((d) => d.key) as ClientFeatureKey[]

const BY_KEY = new Map<string, FeatureDefinition>(FEATURE_DEFINITIONS.map((d) => [d.key, d]))

export function featureDefinition(key: string): FeatureDefinition | undefined {
  return BY_KEY.get(key)
}

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === "string" && BY_KEY.has(value)
}

/** Parses an env value exactly as the feature read it before 0111. */
export function parseFeatureEnv(raw: string | undefined, parse: FeatureEnvParse): boolean {
  switch (parse) {
    case "on_1_true": {
      const v = String(raw ?? "").trim().toLowerCase()
      return v === "on" || v === "1" || v === "true"
    }
    case "exact_true":
      return String(raw ?? "").trim() === "true"
    case "exact_true_raw":
      return raw === "true"
    case "on_only":
      return String(raw ?? "").trim().toLowerCase() === "on"
    case "exact_1":
      return raw === "1"
  }
}

export type FeatureSource = "switch" | "env" | "default" | "vercel"

export type FeatureRow = {
  key: string
  enabled: boolean
  updatedAt: string | null
  updatedBy: number | null
  updatedByName: string | null
  note: string | null
}

/**
 * Pure resolution. `rows` is null when the table can't be read (0111 not
 * applied or the database errored): every switch then falls back to env.
 */
export function resolveFeature(
  def: FeatureDefinition,
  rows: ReadonlyMap<string, FeatureRow> | null,
  env: Record<string, string | undefined>,
): { enabled: boolean; source: FeatureSource } {
  if (def.source === "vercel") {
    const raw = def.envName ? env[def.envName] : undefined
    return { enabled: def.envParse ? parseFeatureEnv(raw, def.envParse) : def.defaultOn, source: "vercel" }
  }
  const row = rows?.get(def.key)
  if (row) return { enabled: row.enabled, source: "switch" }
  const raw = def.envName ? env[def.envName] : undefined
  if (def.envParse && raw !== undefined && String(raw).trim() !== "") {
    return { enabled: parseFeatureEnv(raw, def.envParse), source: "env" }
  }
  return { enabled: def.defaultOn, source: "default" }
}

/**
 * The live value of a switch: its own value (`raw`, from `resolveFeature`),
 * its migration marker, and every switch it requires, transitively (S16).
 * The one place requirements are resolved.
 */
export function effectiveFeatureOn(
  key: string,
  raw: (key: string) => boolean,
  markerApplied: (marker: string) => boolean,
): boolean {
  const def = featureDefinition(key)
  if (!def || !raw(key)) return false
  if (def.requiresMarker && !markerApplied(def.requiresMarker)) return false
  return (def.requires ?? []).every((k) => effectiveFeatureOn(k, raw, markerApplied))
}

/** Every `requiresMarker` in the registry. */
export const FEATURE_MARKERS: readonly string[] = [
  ...new Set(FEATURE_DEFINITIONS.flatMap((d) => ("requiresMarker" in d && d.requiresMarker ? [d.requiresMarker] : []))),
]

function labelList(keys: readonly string[]): string {
  return keys.map((k) => featureDefinition(k)?.label ?? k).join(" and ")
}

/**
 * Why required switches read off, for a refusal or a page hint: a switch
 * saved off says "Turn on X"; one saved on that reads off says why (its
 * migration marker, or its own requirement), so nobody is told to turn on a
 * switch that already shows On (V14).
 */
export function requirementsOffReason(
  off: readonly string[],
  raw: (key: string) => boolean,
  markerApplied: (marker: string) => boolean,
): string {
  const turnOn = off.filter((k) => !raw(k))
  const parts = turnOn.length ? [`Turn on ${labelList(turnOn)} first`] : []
  for (const k of off.filter((x) => raw(x))) {
    const marker = featureDefinition(k)?.requiresMarker
    const own = (featureDefinition(k)?.requires ?? []).filter((r) => !effectiveFeatureOn(r, raw, markerApplied))
    parts.push(
      marker && !markerApplied(marker)
        ? `${labelList([k])} reads off until migration ${marker} runs`
        : `${labelList([k])} reads off until ${labelList(own)} ${own.length === 1 ? "is" : "are"} on`,
    )
  }
  return `${parts.join(". ")}: this switch needs ${off.length === 1 ? "it" : "them"}.`
}

/**
 * Why a switch can't be set to `enabled` now, or null (S16). On needs its
 * migration marker and every switch in its `requires` live (`live`:
 * `effectiveFeatureOn`). Off is
 * refused while a switch that requires it is on (`raw`: its own value), so
 * no switch is left on with its requirement off.
 */
export function featureToggleRefusal(
  key: string,
  enabled: boolean,
  raw: (key: string) => boolean,
  live: (key: string) => boolean,
  markerApplied: (marker: string) => boolean,
): string | null {
  const def = featureDefinition(key)
  if (!def) return null
  if (enabled && def.requiresMarker && !markerApplied(def.requiresMarker)) {
    return `Run migration ${def.requiresMarker} first: this switch needs it.`
  }
  if (enabled) {
    const off = (def.requires ?? []).filter((k) => !live(k))
    return off.length ? requirementsOffReason(off, raw, markerApplied) : null
  }
  const on = (FEATURE_DEFINITIONS as readonly FeatureDefinition[]).filter((d) => d.requires?.includes(key) && raw(d.key)).map((d) => d.key)
  return on.length ? `Turn off ${labelList(on)} first: ${on.length === 1 ? "it needs" : "they need"} this switch.` : null
}

/** Who may toggle: admin roles, or finance admin for finance switches. */
export function canToggleFeature(def: FeatureDefinition, roles: { admin: boolean; financeAdmin: boolean }): boolean {
  if (def.source === "vercel") return false
  return def.toggleRole === "finance_admin" ? roles.financeAdmin : roles.admin
}

/**
 * Env-only value (no database). The live value of a `source: "vercel"`
 * switch: middleware gates on it, since the env is that switch and
 * `requires` still resolves here. Elsewhere it is for pure sync helpers whose
 * callers pass the live value in, and their default in tests; not a live gate
 * for a database switch.
 */
export function featureEnvValue(key: FeatureKey, env: Record<string, string | undefined> = process.env): boolean {
  // No database here: a marker counts as applied (no env-read switch names one).
  return effectiveFeatureOn(
    key,
    (k) => {
      const def = featureDefinition(k)
      return def ? resolveFeature(def, null, env).enabled : false
    },
    () => true,
  )
}

export type UnsavedFeatureSwitch = { key: FeatureKey; enabled: boolean; source: "env" | "default" }

/**
 * Page switches with no feature_switches row, so their live value still comes
 * from the old env var or the default (B7, G9). `rows` null (0111 not run)
 * means none is saved. "vercel" switches are never listed: they stay env only.
 * Saving each one at the value shown freezes today's behaviour in a row.
 */
export function unsavedFeatureSwitches(
  rows: ReadonlyMap<string, FeatureRow> | null,
  env: Record<string, string | undefined>,
): UnsavedFeatureSwitch[] {
  const out: UnsavedFeatureSwitch[] = []
  for (const def of FEATURE_DEFINITIONS as readonly FeatureDefinition[]) {
    if (def.source !== "switch" || rows?.has(def.key)) continue
    const r = resolveFeature(def, null, env)
    out.push({ key: def.key as FeatureKey, enabled: r.enabled, source: r.source === "env" ? "env" : "default" })
  }
  return out
}

/** POST /api/admin/features/save-current outside the production deployment (B7 review, finding 2). */
export const SAVE_CURRENT_NOT_PRODUCTION_MESSAGE =
  "Save current values only runs on the production site, because it saves this deployment's env var values for everyone. Open the production /admin/features and try there."
