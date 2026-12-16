/**
 * Finance sections routes + legacy hub tab equivalents (FN0 / FN1 / FIN-1).
 */

export type FinanceSectionNavItem = {
  path: string
  label: string
  /** Legacy hub `?tab=` this section replaces (redirect map). */
  legacyTab: string
  description: string
}

/**
 * Finance sections (Q645): Month-end is the front door, then three jobs. Each
 * sidebar item owns one tab row; every finance page shows its section's tabs.
 */
export type FinanceSection = {
  /** Sidebar path, also the section's first tab. */
  path: string
  label: string
  description: string
  tabs: readonly FinanceSectionNavItem[]
}

/** Month-end section tabs (FIN2 board, Q650: Periods and Finance owners beside it). */
export const MONTH_END_TAB_ITEMS: readonly FinanceSectionNavItem[] = [
  {
    path: "/finance/month-end",
    label: "Board",
    legacyTab: "month-end",
    description: "Each client's month-end steps, reconciliation to date and sign-offs",
  },
  {
    path: "/finance/periods",
    label: "Periods",
    legacyTab: "overview",
    description: "Finance period rail and runs",
  },
  {
    path: "/finance/owners",
    label: "Billing profiles",
    legacyTab: "owners",
    description: "Finance owner, backup, POs and invoice grouping per client",
  },
] as const

/** Bill: everything we charge clients, in the order it happens. */
export const CLIENTS_BILLING_TAB_ITEMS: readonly FinanceSectionNavItem[] = [
  {
    path: "/finance/invoicing",
    label: "To bill",
    legacyTab: "billing",
    description: "Client billing and receivables",
  },
  {
    path: "/finance/billing-partner",
    label: "Billing partner",
    legacyTab: "billing-partner",
    description: "Advertising Associates packs for the billing month",
  },
  {
    path: "/finance/in-xero",
    label: "In Xero",
    legacyTab: "billing",
    description: "Match Xero drafts to approved invoices before authorise",
  },
  {
    path: "/finance/owed",
    label: "Owed",
    legacyTab: "billing",
    description: "Debtors ledger, live Xero ageing",
  },
  {
    path: "/finance/xero",
    label: "Exceptions",
    legacyTab: "queue",
    description: "Xero exceptions and matches",
  },
] as const

/** Pay: what we owe suppliers and what is still to come (Q647, was Publishers). */
export const PAY_TAB_ITEMS: readonly FinanceSectionNavItem[] = [
  { path: "/finance/costs", label: "Overview", legacyTab: "payables", description: "Booked cost against supplier billed" },
  { path: "/finance/costs/invoices", label: "Supplier invoices", legacyTab: "payables", description: "Supplier invoices by month" },
  { path: "/finance/costs/accruals", label: "Accruals", legacyTab: "accrual", description: "Receivable, payable and accrual by client and month" },
  { path: "/finance/costs/client-pays", label: "Client-pays", legacyTab: "payables", description: "Media the client pays the publisher" },
  { path: "/finance/costs/fixed-cost-margin", label: "Fixed cost margin", legacyTab: "payables", description: "Planned billed against actual platform cost" },
] as const

/** Report: read only views (Q648 Spend and margin, Q649 one Checks tab). */
export const REPORT_TAB_ITEMS: readonly FinanceSectionNavItem[] = [
  { path: "/finance/investment", label: "Spend and margin", legacyTab: "report", description: "Spend and margin reporting" },
  { path: "/finance/forecasting", label: "Forecasting", legacyTab: "forecast", description: "Booked, targets, and variance" },
  { path: "/finance/reports", label: "Checks", legacyTab: "checks", description: "True-up, invoiced against expected, plan against billing" },
] as const

/** The three checks listed on Report > Checks (Q649). Each keeps its own page. */
export const FINANCE_CHECK_ITEMS: readonly { path: string; label: string; description: string }[] = [
  { path: "/finance/reports/true-up", label: "True-up", description: "Invoiced in Xero against the billing schedule on each published plan, per client and month." },
  { path: "/finance/reports/invoiced-vs-expected", label: "Invoiced vs expected", description: "Each Xero invoice against what was expected for it." },
  { path: "/finance/reports/plan-reconciliation", label: "Plan reconciliation", description: "The billing schedule on each published plan against the finance records." },
] as const

export const FINANCE_SECTIONS: readonly FinanceSection[] = [
  { path: "/finance/month-end", label: "Month-end", description: "This month's steps, reconciliation and sign-off", tabs: MONTH_END_TAB_ITEMS },
  { path: "/finance/invoicing", label: "Bill", description: "To bill, billing partner, In Xero, owed and exceptions", tabs: CLIENTS_BILLING_TAB_ITEMS },
  { path: "/finance/costs", label: "Pay", description: "Supplier invoices, accruals, client-pays and fixed cost margin", tabs: PAY_TAB_ITEMS },
  { path: "/finance/investment", label: "Report", description: "Spend and margin, forecasting and checks", tabs: REPORT_TAB_ITEMS },
] as const

/** Sidebar items under FINANCE (Q645): one per section. */
export const FINANCE_SECTION_SIDEBAR_ITEMS: readonly FinanceSectionNavItem[] = FINANCE_SECTIONS.map((s) => ({
  path: s.path,
  label: s.label,
  legacyTab: s.tabs[0]!.legacyTab,
  description: s.description,
}))

/** Every product page path introduced by the sections scaffold (for manifest + tests). */
export const FINANCE_SECTION_PAGE_PATHS = [
  "/finance/home",
  "/finance/invoicing",
  "/finance/billing-partner",
  "/finance/owed",
  "/finance/in-xero",
  "/finance/periods",
  "/finance/xero",
  "/finance/xero/matches",
  "/finance/costs",
  "/finance/costs/invoices",
  "/finance/costs/accruals",
  "/finance/costs/client-pays",
  "/finance/costs/fixed-cost-margin",
  "/finance/investment",
  "/finance/forecasting",
  "/finance/reports/invoiced-vs-expected",
  "/finance/reports/plan-reconciliation",
  "/finance/reports",
  "/finance/owners",
  "/finance/month-end",
] as const

/**
 * Legacy hub `?tab=` → sections path (FN1 / FN7 / FIN-1 permanent redirects).
 * Overview retired → To bill (invoicing). `xero-queue` alias for hub tab `queue`.
 */
export const FINANCE_TAB_TO_SECTION_PATH: Readonly<Record<string, string>> = {
  overview: "/finance/invoicing",
  billing: "/finance/invoicing",
  payables: "/finance/costs/invoices",
  accrual: "/finance/costs/accruals",
  forecast: "/finance/forecasting",
  report: "/finance/investment",
  queue: "/finance/xero",
  "xero-queue": "/finance/xero",
}

/** Serializable sidebar model (Q645: Month-end, Bill, Pay, Report). */
export type FinanceSidebarSnapshot = {
  mode: "expandable"
  label: "Finance"
  landingPath: "/finance/month-end"
  items: ReadonlyArray<{ path: string; label: string }>
}

/** Sidebar is always the expandable sections model (flag kill-switch does not flatten).
 * Paths here are static. Scope query strings are attached at render in AppSidebar
 * via `financeHref` — this snapshot cannot read the Zustand store. */
export function getFinanceSidebarSnapshot(_sectionsEnabled?: boolean): FinanceSidebarSnapshot {
  return {
    mode: "expandable",
    label: "Finance",
    landingPath: "/finance/month-end",
    items: FINANCE_SECTION_SIDEBAR_ITEMS.map((i) => ({ path: i.path, label: i.label })),
  }
}

/** Canonical section path for a legacy hub `?tab=` value (FN1 map). */
export function sectionPathForFinanceTab(tab: string): string | null {
  return FINANCE_TAB_TO_SECTION_PATH[tab] ?? null
}

function normalizeFinancePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1)
  return pathname || "/"
}

function tabMatches(pathname: string, tabPath: string): boolean {
  const p = normalizeFinancePath(pathname)
  // Pay's Overview owns only itself (its siblings are tabs). Every other tab owns its
  // children: Checks owns each check page, Exceptions owns Xero matches.
  if (tabPath === "/finance/costs") return p === tabPath
  return p === tabPath || p.startsWith(`${tabPath}/`)
}

/** The section a finance path belongs to, or null outside the Finance sections. */
export function financeSectionForPath(pathname: string): FinanceSection | null {
  for (const section of FINANCE_SECTIONS) {
    if (section.tabs.some((t) => tabMatches(pathname, t.path))) return section
  }
  return null
}

/** True when the tab is the one showing for this path. */
export function financeTabActive(pathname: string, tabPath: string): boolean {
  return tabMatches(pathname, tabPath)
}

/**
 * The tab row for the current path: the tabs of its section.
 * Periods is omitted when `periodsEnabled` is false (`FINANCE_PERIODS` off, FIN-8).
 * The Month-end board tab is omitted when `monthEndEnabled` is false (finance_month_end off).
 */
export function financeSectionPillsForPath(
  pathname: string,
  opts?: { periodsEnabled?: boolean; monthEndEnabled?: boolean }
): readonly FinanceSectionNavItem[] {
  const section = financeSectionForPath(pathname)
  if (!section) return []
  return section.tabs.filter(
    (t) =>
      !(t.path === "/finance/periods" && opts?.periodsEnabled === false) &&
      !(t.path === "/finance/month-end" && opts?.monthEndEnabled === false)
  )
}

/**
 * Permanent redirect destinations for legacy finance paths (next.config + middleware).
 * Paths land on sections directly (no `?tab=` hop).
 */
export const FINANCE_LEGACY_PATH_REDIRECTS: ReadonlyArray<{
  source: string
  destination: string
}> = [
  { source: "/finance/billing", destination: "/finance/invoicing" },
  { source: "/finance/media", destination: "/finance/invoicing" },
  { source: "/finance/scopes", destination: "/finance/invoicing" },
  { source: "/finance/retainers", destination: "/finance/invoicing" },
  { source: "/finance/sow", destination: "/finance/invoicing" },
  { source: "/finance/receivables", destination: "/finance/invoicing" },
  { source: "/finance/home", destination: "/finance/invoicing" },
  { source: "/finance/publishers", destination: "/finance/costs/invoices" },
  { source: "/finance/accrual", destination: "/finance/costs/accruals" },
  { source: "/finance/forecast", destination: "/finance/forecasting" },
]
