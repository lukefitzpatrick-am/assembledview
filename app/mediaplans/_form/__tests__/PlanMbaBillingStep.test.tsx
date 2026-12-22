/**
 * S3 A2.3: Step 03 is one component on both pages. The billing summary and
 * KPI card get the page's props as given; the page adds its own notice,
 * buttons and note.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const seen: { summary?: unknown; kpis?: unknown } = {}
vi.mock("@/components/billing/MbaBillingAutoCalcSummary", () => ({
  MbaBillingAutoCalcSummary: (props: unknown) => {
    seen.summary = props
    return <div>summary</div>
  },
}))
vi.mock("@/components/kpis/KPISection", () => ({
  KPISection: (props: unknown) => {
    seen.kpis = props
    return <div>kpis</div>
  },
}))

const { PlanMbaBillingStep } = await import("../PlanMbaBillingStep")

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("PlanMbaBillingStep", () => {
  it("renders the heading, the page's notice, summary, buttons, note and the KPI card in order", () => {
    const onOpenBilling = vi.fn()
    const summary = { financials: [], panelIndicators: {}, mediaLabelByType: {}, reconciliationReady: true } as never
    const kpis = { campaignName: "Summer", isLoading: false } as never
    act(() =>
      root.render(
        <PlanMbaBillingStep
          notice={<p>notice</p>}
          summary={summary}
          onOpenBilling={onOpenBilling}
          extraActions={<button type="button">Reset approvals to all-in</button>}
          note={<p>note</p>}
          kpis={kpis}
          extraFees={{ value: [], onChange: vi.fn(), campaignMonths: [] }}
        />
      )
    )
    const text = host.textContent ?? ""
    const order = ["MBA & billing", "notice", "summary", "Open MBA & billing", "Reset approvals to all-in", "note", "KPIs", "kpis"]
    expect(text.startsWith("03MBA & billing") || text.indexOf("MBA & billing") < text.indexOf("notice")).toBe(true)
    let at = -1
    for (const part of order) {
      const next = text.indexOf(part, at + 1)
      expect(next, part).toBeGreaterThan(at)
      at = next
    }
    expect(seen.summary).toEqual(summary)
    expect(seen.kpis).toEqual(kpis)
    expect(host.querySelector("#builder-section-kpis")).not.toBeNull()
    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "Open MBA & billing")!.click())
    expect(onOpenBilling).toHaveBeenCalledTimes(1)
  })
})
