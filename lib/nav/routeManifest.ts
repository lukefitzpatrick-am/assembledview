/**
 * Single source of truth for user-facing route identity.
 * Sidebar labels, breadcrumbs, command palette, and document titles all derive from here.
 *
 * Paths use App Router patterns (`[param]`). Labels are product nouns — Campaigns / Planning —
 * not historical URL segments (mediaplans / behavioural-planner). URLs are never renamed here.
 */

export type NavRole = "admin" | "client" | "any"

/** Lucide icon key — mapped to components in UI consumers only. */
export type RouteIconKey =
  | "LayoutDashboard"
  | "FileText"
  | "Images"
  | "ClipboardList"
  | "ListTodo"
  | "TrendingUp"
  | "Compass"
  | "Building2"
  | "Users"
  | "DollarSign"
  | "BookOpen"
  | "PlusCircle"
  | "UserCircle"
  | "Shield"
  | "Calculator"
  | "Link2"
  | "Layers"
  | "Globe"
  | "Lightbulb"
  | "Cloud"
  | "Clock"
  | "MessageSquare"
  | "Briefcase"
  | "Target"
  | "AlertTriangle"

export type RouteManifestEntry = {
  /** App Router path, e.g. `/mediaplans/mba/[mba_number]/edit`. */
  path: string
  /** Sidebar / palette short name. */
  label: string
  /** Admin sidebar name when it differs from `label` (a section named after its job, e.g. Finance "Bill"). */
  sidebarLabel?: string
  /** Document `<title>` (may be longer than label). */
  title: string
  group?: string
  icon?: RouteIconKey
  /** Defaults to `label` when omitted. */
  breadcrumbLabel?: string
  inPalette: boolean
  /** When true, appears in the admin primary sidebar list (order from ADMIN_SIDEBAR_PATHS). */
  inSidebar?: boolean
  /** Sidebar active-state: exact path match only. */
  sidebarExact?: boolean
  /** Who may see this in the palette / role-gated surfaces. Default: any authenticated. */
  roles?: NavRole[]
  /**
   * Real page that can be linked in breadcrumbs.
   * `false` = intermediate crumb only (no `page.tsx`; linking would 404).
   */
  hasPage?: boolean
  /** Extra cmdk search tokens. */
  searchTerms?: string
  /** Include in the mobile bottom nav (admin). */
  inBottomNav?: boolean
}

/**
 * Routes under `app/` that are intentionally NOT in ROUTE_MANIFEST as product destinations.
 * Keep this list complete so coverage tests stay honest.
 */
export const ROUTE_MANIFEST_EXCLUSIONS: ReadonlyArray<{
  path: string
  reason: string
}> = [
  {
    path: "/auth/[auth0]",
    reason: "Auth0 login, logout, callback, and profile are served by auth0.middleware — no app route handler",
  },
  {
    path: "/api/**",
    reason: "API route handlers — not user-facing UI (out of scope for this manifest)",
  },
  {
    path: "/pacing/admin/relabels",
    reason: "Redirect only: Relabels moved to /data-quality/relabel (Q454); old links keep their query",
  },
  {
    path: "/screen/**",
    reason: "Office wall screen opened by a signed device link on a kiosk, no sign-in and no navigation (wall screen D6)",
  },
  {
    path: "/privacy",
    reason: "Public legal page, reachable signed out, not in navigation",
  },
  {
    path: "/data-deletion",
    reason: "Public legal page, reachable signed out, not in navigation",
  },
  {
    path: "/design-system",
    reason:
      "Internal living style guide, dev only (app/(internal)/layout.tsx returns notFound in production)",
  },
  {
    path: "/pacing/portfolio",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/overview",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/search",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/social",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/programmatic",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/ad-serving",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/direct",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
  {
    path: "/pacing/admin/orphans",
    reason: "Retired Pacing view; the page only redirects (lib/pacing/lines/oldPacingRoutes.ts)",
  },
]

/**
 * Admin sidebar structure (AV-UI-1). Paths must exist in ROUTE_MANIFEST.
 * Top cluster: Home + Knowledge Hub. Groups: Plan / Deliver / Finance / Admin (muted).
 * "Clients" (Deliver) is the one way into a client (Q371, 14 Dec 2026): AppSidebar lists the
 * clients of your followed or owned campaigns under it (Q372). Finance has four sidebar items (FIN-1). Create Campaign is palette-only (verb).
 * Footer: UserMenu only (Users list in Admin; invite via /admin/users/new).
 */
export type AdminSidebarGroupTone = "default" | "muted"

export type AdminSidebarGroup = {
  id: "top" | "newBusiness" | "plan" | "deliver" | "finance" | "work" | "admin"
  /** Null = ungrouped top cluster (no section heading). */
  label: string | null
  tone?: AdminSidebarGroupTone
  paths: readonly string[]
}

export const ADMIN_SIDEBAR_GROUPS: readonly AdminSidebarGroup[] = [
  { id: "top", label: null, paths: ["/dashboard", "/knowledge"] },
  // Luke 14 Dec 2026 (Q360): new business sits above Plan, where a campaign starts.
  // Q383 (Luke 14 Dec 2026): one page holds the totals, the board and what needs you.
  { id: "newBusiness", label: "New business", paths: ["/new-business"] },
  {
    id: "plan",
    label: "Plan",
    // Luke 14 Dec 2026: Schedule ingest is off the sidebar; it opens from the Campaigns page, publishers and the palette.
    paths: ["/tools/behavioural-planner", "/mediaplans", "/scopes-of-work", "/retainers"],
  },
  {
    id: "deliver",
    label: "Deliver",
    paths: ["/pacing", "/creative", "/client"],
  },
  {
    id: "finance",
    label: "Finance",
    // Q645: Month-end (front door), then three jobs. Each owns a tab row (lib/finance/sections/nav.ts).
    paths: ["/finance/month-end", "/finance/invoicing", "/finance/costs", "/finance/investment"],
  },
  {
    // H5 A: day-to-day work tools out of Admin; Admin keeps only admin tools.
    id: "work",
    label: "Work",
    // Data quality holds Sources, the queue and Relabel (Q454: Relabels left Work).
    // Roz (Site Watch) sits after Data quality: both are daily checks staff work through.
    paths: ["/tasks", "/publishers", "/data-quality", "/site-watch"],
  },
  {
    id: "admin",
    label: "Admin",
    tone: "muted",
    paths: [
      "/insights",
      "/admin/users",
      "/admin/m365-reconciliation",
      "/admin/myhours-mapping",
      "/admin/fireflies-unattributed",
      "/admin/reports",
      "/admin/web-reports",
      "/admin/fixes-and-features",
      "/admin/errors",
      "/admin/features",
    ],
  },
] as const

/** Flattened sidebar destinations (order = group order × path order). */
export const ADMIN_SIDEBAR_PATHS = ADMIN_SIDEBAR_GROUPS.flatMap((g) => [...g.paths])

/** Footer now holds UserMenu only. */
export const ADMIN_SIDEBAR_FOOTER_PATHS = [] as const

/** Mobile bottom tabs — Create Campaign removed; Creative keeps a 5th workflow slot. */
export const ADMIN_BOTTOM_NAV_PATHS = [
  "/dashboard",
  "/mediaplans",
  "/pacing",
  "/finance/invoicing",
  "/creative",
] as const

export const ROUTE_MANIFEST: readonly RouteManifestEntry[] = [
  // ── Core nav (sidebar) ─────────────────────────────────────────────
  {
    path: "/",
    label: "Home",
    title: "AssembledView",
    breadcrumbLabel: "Home",
    inPalette: false,
    hasPage: true,
    group: "system",
  },
  {
    path: "/dashboard",
    label: "Home",
    title: "Home",
    icon: "LayoutDashboard",
    inPalette: true,
    inSidebar: true,
    sidebarExact: true,
    inBottomNav: true,
    roles: ["admin"],
    searchTerms: "today dashboard overview home",
    group: "core",
  },
  {
    path: "/mediaplans",
    label: "Campaigns",
    title: "Campaigns",
    icon: "FileText",
    inPalette: true,
    inSidebar: true,
    inBottomNav: true,
    roles: ["admin"],
    searchTerms: "media plans mediaplans mba",
    group: "core",
  },
  {
    path: "/creative",
    label: "Creative",
    title: "Creative",
    icon: "Images",
    inPalette: true,
    inSidebar: true,
    inBottomNav: true,
    roles: ["admin"],
    group: "core",
  },
  {
    path: "/retainers",
    label: "Retainers",
    title: "Media retainers",
    icon: "DollarSign",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "media retainer monthly fee prip performance payment",
    group: "core",
  },
  {
    path: "/scopes-of-work",
    label: "Scopes of Work",
    title: "Scopes of Work",
    icon: "ClipboardList",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "sow scopes",
    group: "core",
  },
  {
    path: "/tasks",
    label: "Codex",
    title: "Codex",
    icon: "ListTodo",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "tasks codex",
    group: "core",
    // Shadow-phase: sidebar also gated by CODEX_SHADOW_ROLES in AppSidebar.
  },
  {
    path: "/tasks/[id]",
    label: "Task",
    title: "Codex Task",
    inPalette: false,
    roles: ["admin"],
    group: "core",
  },
  {
    path: "/tasks/projects/[id]",
    label: "Project board",
    title: "Codex Project",
    inPalette: false,
    roles: ["admin"],
    group: "core",
  },
  {
    path: "/insights",
    label: "Insights",
    title: "Insights",
    icon: "Lightbulb",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "campaign insights library ava learning",
    group: "core",
  },
  {
    path: "/pacing",
    label: "Pacing",
    title: "Pacing",
    icon: "TrendingUp",
    inPalette: true,
    inSidebar: true,
    inBottomNav: true,
    roles: ["admin"],
    group: "core",
    // Index redirects to /pacing/today — still a real route entry.
  },
  {
    path: "/tools/behavioural-planner",
    label: "Planning",
    title: "Planning",
    icon: "Compass",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "demand flow behavioural planner audience",
    group: "core",
  },
  {
    path: "/publishers",
    label: "Publishers",
    title: "Publishers",
    icon: "Building2",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    group: "core",
  },
  {
    path: "/client",
    label: "Clients",
    title: "Clients",
    icon: "Users",
    inPalette: true,
    inSidebar: true,
    sidebarExact: true,
    roles: ["admin"],
    searchTerms: "client hub",
    group: "core",
  },
  {
    path: "/finance",
    label: "Finance",
    title: "Finance",
    icon: "DollarSign",
    inPalette: false,
    inSidebar: false,
    inBottomNav: false,
    roles: ["admin"],
    group: "core",
    // Q646: bare /finance redirects to Month-end (/finance/month-end)
  },
  {
    path: "/knowledge",
    label: "Knowledge Hub",
    title: "Knowledge Hub",
    icon: "BookOpen",
    inPalette: true,
    inSidebar: true,
    roles: ["any"],
    searchTerms: "learning glossary definitions acronyms formulas",
    group: "core",
  },
  {
    path: "/mediaplans/new",
    label: "Create campaign (new)",
    title: "Create campaign",
    icon: "PlusCircle",
    inPalette: false,
    inSidebar: false,
    inBottomNav: false,
    roles: ["admin"],
    searchTerms: "new campaign brief create shell",
  },
  {
    path: "/mediaplans/create",
    label: "Create Campaign",
    title: "Create Campaign",
    icon: "PlusCircle",
    inPalette: true,
    inSidebar: false,
    inBottomNav: false,
    roles: ["admin"],
    searchTerms: "new media plan create campaign",
    group: "core",
    // Verb — not a sidebar noun. Reachable from /mediaplans CTA + palette.
  },
  {
    path: "/admin/users",
    label: "Users",
    title: "Users",
    icon: "Users",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "user management invite admin enrol enrolment users list",
    group: "admin",
  },
  {
    path: "/admin/users/new",
    label: "New user",
    title: "New user",
    icon: "UserCircle",
    inPalette: true,
    inSidebar: false,
    roles: ["admin"],
    searchTerms: "user management invite admin enrol enrolment new user",
    group: "admin",
  },
  {
    path: "/admin/m365-reconciliation",
    label: "Microsoft 365",
    title: "Microsoft 365",
    icon: "Cloud",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "microsoft sharepoint teams graph m365 reconciliation provisioning",
    group: "admin",
  },
  {
    path: "/admin/myhours-mapping",
    label: "MyHours mapping",
    title: "MyHours mapping",
    icon: "Clock",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "myhours time entries unmapped mapping hours",
    group: "admin",
  },
  {
    path: "/admin/fireflies-unattributed",
    label: "Fireflies meetings",
    title: "Fireflies meetings",
    icon: "MessageSquare",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "fireflies meetings transcripts unattributed assign domains clients publishers",
    group: "admin",
  },
  {
    path: "/admin/schedule-ingest",
    label: "Schedule ingest",
    title: "Schedule ingest",
    icon: "Layers",
    inPalette: true,
    inSidebar: false,
    roles: ["admin"],
    searchTerms:
      "schedule ingest upload qms sca jcdecaux publisher review accept panels",
    group: "campaigns",
  },
  {
    path: "/new-business",
    label: "New business",
    title: "New business",
    icon: "Briefcase",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "new business pipeline pitch prospect rfp lead won lost",
    group: "core",
  },
  {
    // Q383: merged into /new-business; the old address sends you there.
    path: "/new-business/opportunities",
    label: "Opportunities",
    title: "Opportunities",
    icon: "Target",
    inPalette: false,
    inSidebar: false,
    roles: ["admin"],
    searchTerms: "new business opportunities pitch prospect rfp lead board",
    group: "core",
  },
  {
    path: "/new-business/opportunities/[id]",
    label: "Opportunity",
    title: "Opportunity",
    inPalette: false,
    roles: ["admin"],
    group: "core",
  },
  {
    path: "/site-watch",
    label: "Roz",
    title: "Roz (Site Watch)",
    icon: "Globe",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "roz site watch client website scan seo canonical tracking gtm robots sitemap",
    group: "core",
  },
  {
    path: "/admin/reports",
    label: "Reports",
    title: "Reports",
    icon: "FileText",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "reports campaign monthly download generate mba commentary",
    group: "admin",
  },
  {
    path: "/admin/screen-links",
    label: "Wall screen links",
    title: "Wall screen links",
    icon: "Link2",
    inPalette: true,
    inSidebar: false,
    roles: ["admin"],
    searchTerms: "wall screen tv office kiosk display link signage board",
    group: "admin",
  },
  {
    // CC1 (Q570, Q571): the client onboarding checklists. Reached from a client's Onboarding tab and Ctrl K.
    path: "/admin/onboarding-checklist",
    label: "Onboarding checklist",
    title: "Onboarding checklist",
    icon: "ClipboardList",
    inPalette: true,
    inSidebar: false,
    roles: ["admin"],
    searchTerms: "onboarding checklist new client set-up template phases day 30 access",
    group: "admin",
  },
  {
    // Q596 (15 Dec 2026): what Patch is fixing and what features are coming, updated twice a day.
    path: "/admin/fixes-and-features",
    label: "Fixes and features",
    title: "Fixes and features",
    icon: "Lightbulb",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "fixes features bugs status patch roadmap coming soon next update what is being built",
    group: "admin",
  },
  {
    // Q864 (21 Dec 2026): errors staff hit, found by the Ref on their screen.
    path: "/admin/errors",
    label: "Errors",
    title: "Errors",
    icon: "AlertTriangle",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "errors error ref reference failed save problem what went wrong support",
    group: "admin",
  },
  {
    path: "/admin/features",
    label: "Features",
    title: "Features",
    icon: "Shield",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "features feature switches flags toggle turn on off env vars true-up billing revisions",
    group: "admin",
  },
  {
    // Admin (Q373, 14 Dec 2026): a setup list of every client's Web & search report. Path kept.
    path: "/admin/web-reports",
    label: "Web reports",
    title: "Web reports",
    icon: "Globe",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "analytics web search reports ga4 google analytics search console builder",
    group: "core",
  },
  {
    path: "/admin/web-reports/[slug]",
    label: "Edit web report",
    title: "Edit web report",
    inPalette: false,
    inSidebar: false,
    roles: ["admin"],
    group: "admin",
  },

  // ── Intermediate crumbs (no page — must not link) ──────────────────
  {
    path: "/tools",
    label: "Tools",
    title: "Tools",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/admin",
    label: "Admin",
    title: "Admin",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/mediaplans/mba",
    label: "MBA",
    title: "MBA",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/mediaplans/mba/[mba_number]",
    label: "MBA",
    title: "MBA",
    breadcrumbLabel: "MBA",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/mediaplans/[id]",
    label: "Campaign",
    title: "Campaign",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/pacing/admin",
    label: "Admin",
    title: "Pacing admin",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/finance/forecast",
    label: "Forecast",
    title: "Forecast",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },
  {
    path: "/finance/forecast/snapshots",
    label: "Snapshots",
    title: "Snapshots",
    inPalette: false,
    hasPage: false,
    group: "crumb",
  },

  // ── Campaign detail surfaces ───────────────────────────────────────
  {
    path: "/mediaplans/mba/[mba_number]",
    label: "Campaign",
    title: "Campaign",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/mba/[mba_number]/edit",
    label: "Edit Campaign",
    title: "Edit Campaign",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/[id]/edit",
    label: "Edit Campaign",
    title: "Edit Campaign",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/mba/[mba_number]/creative",
    label: "Creative",
    title: "Campaign Creative",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/mba/[mba_number]/trafficking",
    label: "Trafficking",
    title: "Trafficking",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/mba/[mba_number]/meta-ads",
    label: "Meta ads",
    title: "Meta ad builder",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },
  {
    path: "/mediaplans/mba/[mba_number]/ingest/[stageId]",
    label: "Parse review",
    title: "Parse review",
    inPalette: false,
    roles: ["admin"],
    group: "campaigns",
  },

  // ── Dashboards (client + admin drill-down) ─────────────────────────
  {
    path: "/dashboard/[slug]",
    label: "Home",
    title: "Client Home",
    icon: "LayoutDashboard",
    inPalette: false,
    roles: ["any"],
    group: "dashboard",
  },
  {
    path: "/dashboard/[slug]/creative",
    label: "Creative",
    title: "Client Creative",
    icon: "Images",
    inPalette: false,
    roles: ["any"],
    group: "dashboard",
  },
  {
    path: "/dashboard/[slug]/[mba_number]",
    label: "Campaign",
    title: "Campaign dashboard",
    inPalette: false,
    roles: ["any"],
    group: "dashboard",
  },
  {
    path: "/dashboard/[slug]/web/builder",
    label: "Web report builder",
    title: "Web report builder",
    inPalette: false,
    inSidebar: false,
    roles: ["admin"],
    group: "dashboard",
  },
  {
    path: "/client/[slug]",
    label: "Client dashboard",
    title: "Client dashboard",
    inPalette: false,
    roles: ["admin"],
    group: "dashboard",
  },
  {
    path: "/client/[slug]/wip",
    label: "WIP view",
    title: "Client WIP",
    inPalette: false,
    roles: ["admin"],
    group: "dashboard",
  },

  // ── Pacing channels ────────────────────────────────────────────────
  {
    path: "/pacing/today",
    label: "Today",
    title: "Pacing · Today",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "pacing today action list behind over pacing kpi",
  },
  {
    path: "/pacing/lines",
    label: "All lines",
    title: "Pacing · All lines",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "pacing lines grid search social programmatic ad serving direct overview",
  },
  {
    path: "/pacing/channels",
    label: "By channel",
    title: "Pacing · By channel",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "pacing by channel tables search social programmatic ad serving direct",
  },
  {
    path: "/pacing/campaign/[mba]",
    label: "Campaign overview",
    title: "Pacing · Campaign",
    inPalette: false,
    roles: ["admin"],
    group: "pacing",
  },
  {
    path: "/pacing/line/[lineItemId]",
    label: "Line deep dive",
    title: "Pacing · Line",
    inPalette: false,
    roles: ["admin"],
    group: "pacing",
  },
  {
    path: "/pacing/campaigns",
    label: "Campaigns",
    title: "Pacing · Campaigns",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "pacing campaigns portfolio cards",
  },
  {
    path: "/pacing/data-issues",
    label: "Data issues",
    title: "Pacing · Data issues",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "orphan line items unmatched delivery not on a line",
  },
  {
    path: "/data-quality/relabel",
    label: "Relabel",
    title: "Data quality · Relabel",
    icon: "Link2",
    // No tab or palette entry (Luke 15 Dec): opened from a source's Relabel button and old links.
    inPalette: false,
    roles: ["admin"],
    searchTerms: "relabel delivery unmapped cm360 relabels",
  },
  {
    path: "/data-quality/sources",
    label: "Data sources",
    title: "Data quality · Sources",
    icon: "Shield",
    // The sidebar's Data quality entry opens this page, so Ctrl K lists that one.
    inPalette: false,
    roles: ["admin"],
    searchTerms: "data sources arrival fivetran snowflake missing late unmatched google meta channel factory",
  },
  {
    path: "/data-quality/clients",
    label: "Connected clients",
    title: "Data quality · Connected clients",
    icon: "Shield",
    inPalette: true,
    roles: ["admin"],
    searchTerms: "connected clients accounts fivetran email data sources why is my data not there missing google meta channel factory vistar",
  },
  {
    path: "/data-quality/queue",
    label: "Data quality queue",
    title: "Data quality · Queue",
    icon: "Shield",
    inPalette: true,
    roles: ["admin"],
    searchTerms: "data quality queue problems owner overdue",
  },
  {
    path: "/data-quality",
    label: "Data quality",
    title: "Data quality",
    icon: "Shield",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    searchTerms: "data quality sources arrival fivetran snowflake missing late unmatched google meta channel factory",
  },
  {
    path: "/pacing/admin/unmapped-placements",
    label: "Unmapped CM360",
    title: "Pacing · Unmapped CM360",
    inPalette: true,
    roles: ["admin"],
    group: "pacing",
    searchTerms: "unmapped cm360 placements",
  },

  // ── Finance children ───────────────────────────────────────────────
  {
    path: "/finance/forecast/snapshots/variance",
    label: "Variance",
    title: "Finance · Variance",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
  },
  {
    path: "/finance/receivables",
    label: "Receivables",
    title: "Receivables",
    inPalette: false,
    roles: ["admin"],
    group: "finance",
    // FN7 permanent redirect → /finance/invoicing
  },
  // Finance sections IA (Q645). Staff-only; sidebar = Month-end, Bill, Pay, Report.
  {
    path: "/finance/home",
    label: "Finance home",
    title: "Finance",
    inPalette: false,
    roles: ["admin"],
    group: "finance",
    // Retired overview — permanent redirect → /finance/invoicing
  },
  {
    path: "/finance/invoicing",
    label: "To bill",
    sidebarLabel: "Bill",
    title: "Finance · To bill",
    icon: "DollarSign",
    inPalette: true,
    inSidebar: true,
    inBottomNav: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "billing receivables invoicing clients billing finance to bill",
  },
  {
    path: "/finance/billing-partner",
    label: "Billing partner",
    title: "Finance · Billing partner",
    icon: "FileText",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "billing partner advertising associates aa pack",
  },
  {
    path: "/finance/owed",
    label: "Owed",
    title: "Finance · Owed",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "owed debtors ageing overdue receivables xero ar clients billing",
  },
  {
    path: "/finance/in-xero",
    label: "In Xero",
    title: "Finance · In Xero",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "xero draft match invoices authorise pull clients billing",
  },
  {
    path: "/finance/periods",
    label: "Periods",
    title: "Finance · Periods",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "periods clients billing",
  },
  {
    path: "/finance/month-end",
    label: "Month-end",
    title: "Finance · Month-end",
    icon: "Clock",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "month end reconciliation sign off close billing steps po locked approved sent xero drafts",
  },
  {
    path: "/finance/owners",
    label: "Billing profiles",
    title: "Finance · Billing profiles",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "finance owner backup responsibilities clients billing profile purchase order po invoice grouping who does this client",
  },
  {
    path: "/finance/xero",
    label: "Exceptions",
    title: "Finance · Exceptions",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "xero queue match exceptions clients billing invoicing",
  },
  {
    path: "/finance/xero/matches",
    label: "Xero matches",
    title: "Finance · Xero matches",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "xero match pc6 divergence",
  },
  {
    path: "/finance/costs",
    label: "Pay",
    breadcrumbLabel: "Pay",
    title: "Finance · Pay",
    icon: "Building2",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "costs payables publisher invoices accruals client-pays finance",
  },
  {
    path: "/finance/costs/invoices",
    label: "Supplier invoices",
    title: "Finance · Supplier invoices",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
  },
  {
    path: "/finance/costs/accruals",
    label: "Accruals",
    title: "Finance · Accruals",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
  },
  {
    path: "/finance/costs/client-pays",
    label: "Client-pays",
    title: "Finance · Client-pays",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "client pays publisher direct excluded payables",
  },
  {
    path: "/finance/costs/fixed-cost-margin",
    label: "Fixed cost margin",
    title: "Finance · Fixed cost margin",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "fixed cost margin platform spend dv360 youtube taboola meta tiktok billed actual",
  },
  {
    path: "/finance/investment",
    label: "Spend and margin",
    sidebarLabel: "Report",
    title: "Finance · Spend and margin",
    icon: "Calculator",
    inPalette: true,
    inSidebar: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "report spend margin investment finance",
  },
  {
    path: "/finance/forecasting",
    label: "Forecasting",
    title: "Finance · Forecasting",
    icon: "TrendingUp",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "forecast booked targets variance finance",
  },
  {
    path: "/finance/reports/invoiced-vs-expected",
    label: "Invoiced vs expected",
    title: "Finance · Invoiced vs expected",
    icon: "FileText",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "invoiced vs expected xero subtotal delta finance report",
  },
  {
    path: "/finance/reports/plan-reconciliation",
    label: "Plan reconciliation",
    title: "Finance · Plan reconciliation",
    icon: "FileText",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "plan reconciliation schedule months billing gap export finance check",
  },
  {
    path: "/finance/reports",
    label: "Checks",
    title: "Finance · Checks",
    inPalette: true,
    roles: ["admin"],
    group: "finance",
    searchTerms: "checks reconciliation true-up invoiced vs expected plan against billing finance report",
  },
  {
    path: "/finance/reports/true-up",
    label: "True-up",
    title: "Finance · True-up",
    icon: "FileText",
    inPalette: false,
    roles: ["admin"],
    group: "finance",
    searchTerms: "true-up true up invoiced vs billing schedule fee ad serving gap xero finance",
  },

  // ── Scopes ─────────────────────────────────────────────────────────
  {
    path: "/scopes-of-work/create",
    label: "Create scope",
    title: "Create Scope of Work",
    inPalette: false,
    roles: ["admin"],
    group: "scopes",
  },
  {
    path: "/scopes-of-work/templates",
    label: "Scope templates",
    title: "Scope templates",
    inPalette: true,
    roles: ["admin"],
    group: "scopes",
    searchTerms: "scope templates seo ai search digital decode found or forgotten pilot or passenger organic social influencer guidance",
  },
  {
    path: "/scopes-of-work/[id]",
    label: "Scope",
    title: "Scope of Work",
    inPalette: false,
    roles: ["admin"],
    group: "scopes",
  },
  {
    path: "/scopes-of-work/[id]/edit",
    label: "Edit scope",
    title: "Edit Scope of Work",
    inPalette: false,
    roles: ["admin"],
    group: "scopes",
  },

  // ── Publishers ─────────────────────────────────────────────────────
  {
    path: "/publishers/[publisherId]",
    label: "Publisher",
    title: "Publisher",
    inPalette: false,
    roles: ["admin"],
    group: "publishers",
  },

  // ── Knowledge Hub ──────────────────────────────────────────────────
  {
    path: "/knowledge/definitions",
    label: "Glossary",
    title: "Knowledge Hub · Glossary",
    breadcrumbLabel: "Glossary",
    icon: "BookOpen",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
    searchTerms: "definitions terms",
  },
  {
    path: "/knowledge/acronyms",
    label: "Acronyms",
    title: "Knowledge Hub · Acronyms",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/formulas",
    label: "Formulas",
    title: "Knowledge Hub · Formulas",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
    searchTerms: "cpm roas media math",
  },
  {
    path: "/knowledge/[section]",
    label: "Glossary",
    title: "Knowledge Hub · Glossary",
    inPalette: false,
    roles: ["any"],
    group: "knowledge",
    // Catch-all page file for definitions | acronyms | formulas
  },
  {
    path: "/knowledge/calculators",
    label: "Calculators",
    title: "Knowledge Hub · Calculators",
    icon: "Calculator",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/guides",
    label: "Guides",
    title: "Knowledge Hub · Guides",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/guides/[slug]",
    label: "Guide",
    title: "Knowledge Hub · Guide",
    inPalette: false,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/platforms",
    label: "Platforms",
    title: "Knowledge Hub · Platforms",
    icon: "Layers",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/platforms/[slug]",
    label: "Platform",
    title: "Knowledge Hub · Platform",
    inPalette: false,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/resources",
    label: "Resources",
    title: "Knowledge Hub · Resources",
    icon: "Globe",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },
  {
    path: "/knowledge/utm-builder",
    label: "UTM Builder",
    title: "Knowledge Hub · UTM Builder",
    icon: "Link2",
    inPalette: true,
    roles: ["any"],
    group: "knowledge",
  },

  // ── Account / profile / misc ───────────────────────────────────────
  {
    path: "/account",
    label: "Account",
    title: "Account",
    inPalette: true,
    roles: ["any"],
    group: "account",
  },
  {
    path: "/profile",
    label: "Profile",
    title: "Profile",
    inPalette: true,
    roles: ["any"],
    group: "account",
  },
  {
    path: "/support",
    label: "Support",
    title: "Support",
    inPalette: true,
    roles: ["any"],
    group: "account",
  },
  {
    path: "/admin/media-container-best-practice",
    label: "Media container best practice",
    title: "Media container best practice",
    inPalette: true,
    roles: ["admin"],
    group: "admin",
    searchTerms: "kpi best practice container",
  },
  // ── Error / gate pages (shared AccessDenied; routes kept for fail-closed redirects) ──
  {
    path: "/403",
    label: "Access denied",
    title: "Access denied",
    inPalette: false,
    group: "system",
  },
  {
    path: "/forbidden",
    label: "Forbidden",
    title: "Forbidden",
    inPalette: false,
    group: "system",
  },
  {
    path: "/unauthorized",
    label: "Unauthorized",
    title: "Unauthorized",
    inPalette: false,
    group: "system",
  },
  {
    path: "/view-as",
    label: "View as client",
    title: "View as client",
    inPalette: false,
    hasPage: false,
    group: "system",
  },
  {
    // Admin confirm page for a client view (GET renders the form; the form POSTs).
    path: "/view-as/start",
    label: "View as client",
    title: "View as client",
    inPalette: false,
    roles: ["admin"],
    group: "system",
  },
  {
    // Where middleware sends an admin whose client view lapsed.
    path: "/view-as/ended",
    label: "Client view ended",
    title: "Client view ended",
    inPalette: false,
    roles: ["admin"],
    group: "system",
  },

]

// ── Helpers ────────────────────────────────────────────────────────────

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Convert `/mediaplans/mba/[mba_number]/edit` → regex matching concrete URLs. */
export function pathPatternToRegExp(pattern: string): RegExp {
  const parts = pattern.split("/").map((seg) => {
    if (!seg) return ""
    if (seg.startsWith("[[...") && seg.endsWith("]]")) return ".+"
    if (seg.startsWith("[...") && seg.endsWith("]")) return ".+"
    if (seg.startsWith("[") && seg.endsWith("]")) return "[^/]+"
    return escapeRegex(seg)
  })
  return new RegExp(`^${parts.join("/")}$`)
}

/** Prefer the most specific (longest pattern) match. */
export function matchRoute(pathname: string): RouteManifestEntry | null {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname || "/"

  let best: RouteManifestEntry | null = null
  let bestLen = -1
  for (const entry of ROUTE_MANIFEST) {
    if (pathPatternToRegExp(entry.path).test(normalized)) {
      if (entry.path.length > bestLen) {
        best = entry
        bestLen = entry.path.length
      }
    }
  }
  return best
}

export function getRouteByExactPath(path: string): RouteManifestEntry | undefined {
  return ROUTE_MANIFEST.find((r) => r.path === path)
}

export function breadcrumbLabelForPath(pathname: string): string {
  const hit = matchRoute(pathname)
  if (hit) {
    const patternSegs = hit.path.split("/").filter(Boolean)
    const pathSegs = pathname.split("/").filter(Boolean)
    const lastPat = patternSegs[patternSegs.length - 1]
    if (
      lastPat?.startsWith("[") &&
      pathSegs.length === patternSegs.length &&
      /mba_number|publisherId|^\[id\]$|slug/.test(lastPat)
    ) {
      return pathSegs[pathSegs.length - 1]!
    }
    return hit.breadcrumbLabel ?? hit.label
  }
  const segment = pathname.split("/").filter(Boolean).pop() ?? pathname
  if (/^[A-Z0-9][-A-Z0-9_]+$/i.test(segment) && segment.length > 3) return segment
  return segment
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

export function isLinkablePath(pathname: string): boolean {
  if (pathname === "/" || pathname === "") return true
  const hit = matchRoute(pathname)
  if (!hit) {
    // Prefix hubs under known page trees (e.g. knowledge deep links already matched)
    return false
  }
  return hit.hasPage !== false
}

export function pageMetadata(path: string): { title: string } {
  const entry = getRouteByExactPath(path)
  if (!entry) {
    throw new Error(`pageMetadata: path not in ROUTE_MANIFEST: ${path}`)
  }
  return { title: entry.title }
}

export function resolveDocumentTitle(pathname: string): string {
  const hit = matchRoute(pathname)
  return hit?.title ?? "AssembledView"
}

/**
 * Visibility for the relabel page and its links (`/data-quality/relabel`).
 * Staff rule for the relabel page and nav: admin, and not a client (the page
 * fence sends any client-role session elsewhere). No role sees nothing (C-455).
 */
export function canSeeRelabelNav(roles: readonly string[] | null | undefined): boolean {
  return Boolean(roles?.includes("admin")) && !roles?.includes("client")
}

function rolesAllow(entry: RouteManifestEntry, isAdmin: boolean): boolean {
  const roles = entry.roles ?? ["any"]
  if (roles.includes("any")) return true
  if (isAdmin && roles.includes("admin")) return true
  if (!isAdmin && roles.includes("client")) return true
  return false
}

export type NavLink = {
  path: string
  label: string
  icon?: RouteIconKey
  exact?: boolean
  searchTerms?: string
}

/** Admin primary sidebar rows — order from ADMIN_SIDEBAR_GROUPS. */
export function getAdminSidebarNav(): NavLink[] {
  return ADMIN_SIDEBAR_PATHS.map((path) => {
    const entry = getRouteByExactPath(path)
    if (!entry) throw new Error(`ADMIN_SIDEBAR_PATHS missing manifest entry: ${path}`)
    return {
      path: entry.path,
      label: entry.sidebarLabel ?? entry.label,
      icon: entry.icon,
      exact: entry.sidebarExact,
      searchTerms: entry.searchTerms,
    }
  })
}

export function getAdminSidebarGroups(): Array<
  AdminSidebarGroup & { items: NavLink[] }
> {
  return ADMIN_SIDEBAR_GROUPS.map((group) => ({
    ...group,
    items: group.paths.map((path) => {
      const entry = getRouteByExactPath(path)
      if (!entry) throw new Error(`ADMIN_SIDEBAR_GROUPS missing manifest entry: ${path}`)
      return {
        path: entry.path,
        label: entry.sidebarLabel ?? entry.label,
        icon: entry.icon,
        exact: entry.sidebarExact,
        searchTerms: entry.searchTerms,
      }
    }),
  }))
}

export function getAdminSidebarFooterNav(): NavLink[] {
  return ADMIN_SIDEBAR_FOOTER_PATHS.map((path) => {
    const entry = getRouteByExactPath(path)
    if (!entry) throw new Error(`ADMIN_SIDEBAR_FOOTER_PATHS missing manifest entry: ${path}`)
    return {
      path: entry.path,
      label: entry.label,
      icon: entry.icon,
      searchTerms: entry.searchTerms,
    }
  })
}

export function getAdminBottomNav(): NavLink[] {
  return ADMIN_BOTTOM_NAV_PATHS.map((path) => {
    const entry = getRouteByExactPath(path)
    if (!entry) throw new Error(`ADMIN_BOTTOM_NAV_PATHS missing manifest entry: ${path}`)
    return {
      path: entry.path,
      label: entry.sidebarLabel ?? entry.label,
      icon: entry.icon,
      exact: entry.sidebarExact,
    }
  })
}

/**
 * Palette destinations. Admin: every `inPalette` entry allowed for admin.
 * Client: Knowledge Hub + account surfaces + their slug dashboard templates (resolved by caller).
 */
export function getPaletteNav(isAdmin: boolean): NavLink[] {
  return ROUTE_MANIFEST.filter((e) => e.inPalette && e.hasPage !== false && rolesAllow(e, isAdmin)).map(
    (e) => ({
      path: e.path,
      label: e.label,
      icon: e.icon,
      searchTerms: e.searchTerms,
    })
  )
}

/** Concrete palette paths for a client user (substitutes [slug]). */
export function getClientPaletteNav(userClient: string | null): NavLink[] {
  const items: NavLink[] = []
  if (userClient) {
    const home = getRouteByExactPath("/dashboard/[slug]")
    const creative = getRouteByExactPath("/dashboard/[slug]/creative")
    if (home) {
      items.push({
        path: `/dashboard/${userClient}`,
        label: home.label,
        icon: home.icon,
        searchTerms: "dashboard client",
      })
    }
    if (creative) {
      items.push({
        path: `/dashboard/${userClient}/creative`,
        label: creative.label,
        icon: creative.icon,
      })
    }
  }
  for (const path of ["/knowledge", "/account", "/profile", "/support"] as const) {
    const e = getRouteByExactPath(path)
    if (e?.inPalette) {
      items.push({ path: e.path, label: e.label, icon: e.icon, searchTerms: e.searchTerms })
    }
  }
  return items
}

/** App-router file path → manifest path (strip route groups). */
export function filePathToRoutePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/")
  const idx = normalized.indexOf("app/")
  const rel = idx >= 0 ? normalized.slice(idx + 4) : normalized
  const withoutPage = rel.replace(/\/page\.tsx$/, "").replace(/^page\.tsx$/, "")
  const noGroups = withoutPage
    .split("/")
    .filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")))
    .join("/")
  return noGroups ? `/${noGroups}` : "/"
}
