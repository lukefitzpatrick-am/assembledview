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

/** Sidebar items under FINANCE (FIN-1). Billing partner sits beside Clients billing. */
export const FINANCE_SECTION_SIDEBAR_ITEMS: readonly FinanceSectionNavItem[] = [
  {
    path: "/finance/invoicing",
    label: "Clients billing",
    legacyTab: "billing",
    description: "To bill, In Xero, owed, exceptions, and periods",
  },
  {
    path: "/finance/billing-partner",
    label: "Billing partner",
    legacyTab: "billing-partner",
    description: "Advertising Associates packs for the billing month",
  },
  {
    path: "/finance/costs",
    label: "Publishers",
    legacyTab: "payables",
    description: "Publisher invoices and accruals",
  },
  {
    path: "/finance/forecasting",
    label: "Forecasting",
    legacyTab: "forecast",
    description: "Booked, targets, and variance",
  },
  {
    path: "/finance/investment",
    label: "Investment",
    legacyTab: "report",
    description: "Spend and margin reporting",
  },
  {
    path: "/finance/reports/invoiced-vs-expected",
    label: "Invoiced vs expected",
    legacyTab: "invoiced-vs-expected",
    description: "AV expected against the Xero subtotal",
  },
  {
    path: "/finance/reports/plan-reconciliation",
    label: "Plan reconciliation",
    legacyTab: "plan-reconciliation",
    description: "Finance figure against billing schedule_months, to the cent",
  },
] as const

/**
 * In-page tabs for the Clients billing sidebar item, in lifecycle order
 * (To bill | In Xero | Owed | Exceptions | Periods). Labels are not URLs.
 * Forecasting and Investment have no cross-section tab bar (FIN-1).
 */
export const CLIENTS_BILLING_TAB_ITEMS: readonly FinanceSectionNavItem[] = [
  {
    path: "/finance/invoicing",
    label: "To bill",
    legacyTab: "billing",
    description: "Client billing and receivables",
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
    description: "Debtors ledger — live Xero AR ageing",
  },
  {
    path: "/finance/xero",
    label: "Exceptions",
    legacyTab: "queue",
    description: "Xero exceptions and PC6 matches",
  },
  {
    path: "/finance/periods",
    label: "Periods",
    legacyTab: "overview",
    description: "Finance period rail and runs",
  },
  {
    path: "/finance/owners",
    label: "Owners",
    legacyTab: "owners",
    description: "Finance owner per client (FP-6)",
  },
] as const

/** Month-end tab (FIN2, switch finance_month_end): shown first in the Clients billing tabs when on. */
export const MONTH_END_TAB_ITEM: FinanceSectionNavItem = {
  path: "/finance/month-end",
  label: "Month-end",
  legacyTab: "month-end",
  description: "Each client's month-end steps, reconciliation to date and sign-offs",
}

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
  "/finance/owners",
] as const

/**
 * Legacy hub `?tab=` → sections path (FN1 / FN7 / FIN-1 permanent redirects).
 * Overview retired → Clients billing (invoicing). `xero-queue` alias for hub tab `queue`.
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

/** Serializable sidebar model (FIN-1 — four FINANCE items). */
export type FinanceSidebarSnapshot = {
  mode: "expandable"
  label: "Finance"
  landingPath: "/finance/invoicing"
  items: ReadonlyArray<{ path: string; label: string }>
}

/** Sidebar is always the expandable sections model (flag kill-switch does not flatten).
 * Paths here are static. Scope query strings are attached at render in AppSidebar
 * via `financeHref` — this snapshot cannot read the Zustand store. */
export function getFinanceSidebarSnapshot(_sectionsEnabled?: boolean): FinanceSidebarSnapshot {
  return {
    mode: "expandable",
    label: "Finance",
    landingPath: "/finance/invoicing",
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

/** True when pathname belongs to the Clients billing sidebar item (incl. Owed / In Xero / Periods / Xero). */
export function isClientsBillingPath(pathname: string): boolean {
  const p = normalizeFinancePath(pathname)
  return (
    p === "/finance/invoicing" ||
    p.startsWith("/finance/invoicing/") ||
    p === "/finance/owed" ||
    p.startsWith("/finance/owed/") ||
    p === "/finance/in-xero" ||
    p.startsWith("/finance/in-xero/") ||
    p === "/finance/periods" ||
    p.startsWith("/finance/periods/") ||
    p === "/finance/xero" ||
    p.startsWith("/finance/xero/") ||
    p === "/finance/owners" ||
    p.startsWith("/finance/owners/") ||
    p === "/finance/month-end"
  )
}

/**
 * In-shell tab pills for the current path.
 * Clients billing → To bill | In Xero | Owed | Exceptions | Periods | Owners.
 * Periods is omitted when `periodsEnabled` is false (`FINANCE_PERIODS` off — FIN-8).
 * Month-end leads the tabs only when `monthEndEnabled` is true (finance_month_end on).
 * Publishers keeps CostsSubNav only (no shell pills).
 * Forecasting / Investment → none (dedicated sidebar items).
 */
export function financeSectionPillsForPath(
  pathname: string,
  opts?: { periodsEnabled?: boolean; monthEndEnabled?: boolean }
): readonly FinanceSectionNavItem[] {
  if (!isClientsBillingPath(pathname)) return []
  const periodsEnabled = opts?.periodsEnabled !== false
  const tabs = periodsEnabled ? CLIENTS_BILLING_TAB_ITEMS : CLIENTS_BILLING_TAB_ITEMS.filter((item) => item.path !== "/finance/periods")
  return opts?.monthEndEnabled === true ? [MONTH_END_TAB_ITEM, ...tabs] : tabs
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
