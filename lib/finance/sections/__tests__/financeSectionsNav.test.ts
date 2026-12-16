import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import {
  CLIENTS_BILLING_TAB_ITEMS,
  FINANCE_CHECK_ITEMS,
  FINANCE_LEGACY_PATH_REDIRECTS,
  FINANCE_SECTION_PAGE_PATHS,
  FINANCE_SECTIONS,
  FINANCE_SECTION_SIDEBAR_ITEMS,
  FINANCE_TAB_TO_SECTION_PATH,
  financeSectionForPath,
  financeSectionPillsForPath,
  financeTabActive,
  getFinanceSidebarSnapshot,
  sectionPathForFinanceTab,
} from "../nav.js"
import { ADMIN_SIDEBAR_GROUPS, getRouteByExactPath } from "../../../nav/routeManifest.js"

test("every finance sections page path is in the route manifest as admin-gated", () => {
  for (const path of FINANCE_SECTION_PAGE_PATHS) {
    const entry = getRouteByExactPath(path)
    assert.ok(entry, `missing manifest entry for ${path}`)
    assert.ok(entry!.roles?.includes("admin"), `${path} must be admin-gated`)
  }
})

test("tab redirect map covers hub tabs + xero-queue alias (FN1 / FIN-1)", () => {
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.overview, "/finance/invoicing")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.billing, "/finance/invoicing")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.payables, "/finance/costs/invoices")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.accrual, "/finance/costs/accruals")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.forecast, "/finance/forecasting")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.report, "/finance/investment")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH.queue, "/finance/xero")
  assert.equal(FINANCE_TAB_TO_SECTION_PATH["xero-queue"], "/finance/xero")
  assert.equal(sectionPathForFinanceTab("billing"), "/finance/invoicing")
  assert.equal(sectionPathForFinanceTab("unknown"), null)
})

test("legacy path redirects land on sections (no ?tab= hop)", () => {
  const bySource = Object.fromEntries(
    FINANCE_LEGACY_PATH_REDIRECTS.map((r) => [r.source, r.destination])
  )
  assert.equal(bySource["/finance/receivables"], "/finance/invoicing")
  assert.equal(bySource["/finance/billing"], "/finance/invoicing")
  assert.equal(bySource["/finance/home"], "/finance/invoicing")
  assert.equal(bySource["/finance/publishers"], "/finance/costs/invoices")
  assert.equal(bySource["/finance/accrual"], "/finance/costs/accruals")
  assert.equal(bySource["/finance/forecast"], "/finance/forecasting")
})

test("sidebar snapshot is the four Finance sections (Q645-647)", () => {
  const snap = getFinanceSidebarSnapshot()
  assert.deepEqual(snap, {
    mode: "expandable",
    label: "Finance",
    landingPath: "/finance/month-end",
    items: [
      { path: "/finance/month-end", label: "Month-end" },
      { path: "/finance/invoicing", label: "Bill" },
      { path: "/finance/costs", label: "Pay" },
      { path: "/finance/investment", label: "Report" },
    ],
  })
  assert.equal(FINANCE_SECTION_SIDEBAR_ITEMS.length, 4)
  assert.deepEqual(
    FINANCE_SECTIONS.map((s) => s.path),
    FINANCE_SECTION_SIDEBAR_ITEMS.map((i) => i.path)
  )
  assert.deepEqual(
    ADMIN_SIDEBAR_GROUPS.find((g) => g.id === "finance")?.paths,
    FINANCE_SECTIONS.map((s) => s.path),
    "sidebar Finance group and FINANCE_SECTIONS must list the same sections"
  )
})

test("each section has one tab row (Q645, Q649, Q650)", () => {
  const labels = (pathname: string) => financeSectionPillsForPath(pathname).map((i) => i.label)
  assert.deepEqual(labels("/finance/month-end"), ["Board", "Periods", "Billing profiles"])
  assert.deepEqual(labels("/finance/owners"), ["Board", "Periods", "Billing profiles"])
  assert.deepEqual(labels("/finance/invoicing"), ["To bill", "Billing partner", "In Xero", "Owed", "Exceptions"])
  assert.deepEqual(labels("/finance/xero/matches"), labels("/finance/invoicing"))
  assert.deepEqual(labels("/finance/costs"), ["Overview", "Supplier invoices", "Accruals", "Client-pays", "Fixed cost margin"])
  assert.deepEqual(labels("/finance/costs/accruals"), labels("/finance/costs"))
  assert.deepEqual(labels("/finance/investment"), ["Spend and margin", "Forecasting", "Checks"])
  assert.deepEqual(labels("/finance/reports/true-up"), labels("/finance/investment"))
  assert.deepEqual(CLIENTS_BILLING_TAB_ITEMS.map((i) => i.path), [
    "/finance/invoicing",
    "/finance/billing-partner",
    "/finance/in-xero",
    "/finance/owed",
    "/finance/xero",
  ])
  assert.equal(financeSectionPillsForPath("/finance/forecast/snapshots").length, 0)
  assert.equal(financeSectionPillsForPath("/admin").length, 0)
})

test("section and tab matching", () => {
  assert.equal(financeSectionForPath("/finance/periods")?.label, "Month-end")
  assert.equal(financeSectionForPath("/finance/billing-partner")?.label, "Bill")
  assert.equal(financeSectionForPath("/finance/costs/invoices")?.label, "Pay")
  assert.equal(financeSectionForPath("/finance/reports/plan-reconciliation")?.label, "Report")
  assert.equal(financeSectionForPath("/finance/forecast"), null)
  // Pay Overview lights only on its own page, not on every Pay page.
  assert.equal(financeTabActive("/finance/costs", "/finance/costs"), true)
  assert.equal(financeTabActive("/finance/costs/accruals", "/finance/costs"), false)
  assert.equal(financeTabActive("/finance/costs/accruals", "/finance/costs/accruals"), true)
  assert.equal(financeTabActive("/finance/xero/matches", "/finance/xero"), true)
  assert.equal(financeTabActive("/finance/reports/true-up", "/finance/reports"), true)
  assert.equal(financeTabActive("/finance/reports/", "/finance/reports"), true)
})

test("Periods hides when FINANCE_PERIODS is off (FIN-8); Board hides when finance_month_end is off", () => {
  assert.deepEqual(
    financeSectionPillsForPath("/finance/owners", { periodsEnabled: false }).map((i) => i.label),
    ["Board", "Billing profiles"]
  )
  assert.deepEqual(
    financeSectionPillsForPath("/finance/periods", { monthEndEnabled: false }).map((i) => i.label),
    ["Periods", "Billing profiles"]
  )
  assert.equal(financeSectionPillsForPath("/finance/invoicing", { periodsEnabled: false, monthEndEnabled: false }).length, 5)
})

test("Checks lists the three checks, each a manifest page", () => {
  assert.deepEqual(FINANCE_CHECK_ITEMS.map((i) => i.path), [
    "/finance/reports/true-up",
    "/finance/reports/invoiced-vs-expected",
    "/finance/reports/plan-reconciliation",
  ])
  for (const item of FINANCE_CHECK_ITEMS) assert.ok(getRouteByExactPath(item.path), item.path)
})

test("old tab labels were never URLs and do not redirect", () => {
  for (const label of ["Invoicing", "Xero", "To bill", "Exceptions", "Owed", "In Xero"]) {
    assert.equal(sectionPathForFinanceTab(label), null, `${label} is a display label, not a ?tab=`)
    assert.equal(FINANCE_TAB_TO_SECTION_PATH[label], undefined)
  }
  const sources = FINANCE_LEGACY_PATH_REDIRECTS.map((r) => r.source)
  assert.ok(!sources.includes("/finance/Invoicing"))
  assert.ok(!sources.includes("/finance/Xero"))
  assert.ok(!sources.includes("/To bill"))
  assert.equal(
    FINANCE_LEGACY_PATH_REDIRECTS.find((r) => r.source === "/finance/invoicing"),
    undefined,
    "canonical /finance/invoicing is a live route, not a redirect source"
  )
  assert.equal(
    FINANCE_LEGACY_PATH_REDIRECTS.find((r) => r.source === "/finance/xero"),
    undefined,
    "canonical /finance/xero is a live route, not a redirect source"
  )
  assert.equal(
    FINANCE_LEGACY_PATH_REDIRECTS.find((r) => r.source === "/finance/in-xero"),
    undefined
  )
  assert.equal(
    FINANCE_LEGACY_PATH_REDIRECTS.find((r) => r.source === "/finance/owed"),
    undefined
  )
})

test("next.config permanent redirects cover FN1 legacy paths + tab query map", () => {
  const cfg = readFileSync(join(process.cwd(), "next.config.mjs"), "utf8")
  for (const { source, destination } of FINANCE_LEGACY_PATH_REDIRECTS) {
    assert.match(
      cfg,
      new RegExp(
        `source:\\s*"${source.replace(/\//g, "\\/")}"[\\s\\S]*?destination:\\s*"${destination.replace(/\//g, "\\/")}"`
      ),
      `next.config missing path redirect ${source} → ${destination}`
    )
  }
  for (const [tab, dest] of Object.entries(FINANCE_TAB_TO_SECTION_PATH)) {
    if (tab === "xero-queue") {
      assert.match(cfg, /value:\s*"xero-queue"/)
      assert.match(cfg, /destination:\s*"\/finance\/xero"/)
      continue
    }
    assert.match(
      cfg,
      new RegExp(`value:\\s*"${tab}"[\\s\\S]{0,200}?destination:\\s*"${dest.replace(/\//g, "\\/")}"`),
      `next.config missing tab=${tab} → ${dest}`
    )
  }
  assert.match(
    cfg,
    /source:\s*"\/finance",\s*destination:\s*"\/finance\/month-end"/,
    "next.config missing bare /finance → /finance/month-end (Q646)"
  )
})
