/**
 * C-280 R3: the billing window's Fees, Ad Serving and Production section is
 * one component on both plan pages: a Reset per bucket, the auto value under
 * each cell, the fee drift only when it is more than rounding.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Accordion } from "@/components/ui/accordion"
import type { BillingMonth } from "@/lib/billing/types"

type CostProps = { onBlur: (raw: string) => void; cellKey: { rowId: string; monthYear: string } }
const cells: CostProps[] = []
vi.mock("@/components/billing/ManualBillingSpreadsheetCostInput", () => ({
  ManualBillingSpreadsheetCostInput: (props: CostProps) => {
    cells.push(props)
    return <span>cost</span>
  },
}))

const { PlanManualBillingCosts } = await import("../PlanManualBillingCosts")

const month = (monthYear: string, fee: string): BillingMonth =>
  ({
    monthYear,
    mediaTotal: "$0.00",
    feeTotal: fee,
    totalAmount: "$0.00",
    adservingTechFees: "$20.00",
    production: "$0.00",
    mediaCosts: {},
  }) as unknown as BillingMonth

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  cells.length = 0
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function render(feeDrift: number) {
  const onCostReset = vi.fn()
  const onCellCommit = vi.fn()
  act(() =>
    root.render(
      <Accordion type="multiple" value={["manual-billing-costs"]}>
        <PlanManualBillingCosts
          mediaTypes={[]}
          mediaFlags={{}}
          months={[month("August 2026", "$100.00"), month("September 2026", "$150.00")]}
          setMonths={vi.fn()}
          autoMonths={[month("August 2026", "$125.00")]}
          formatter={new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })}
          costPreBill={{ fee: false, adServing: false, production: false }}
          onCostPreBillToggle={vi.fn()}
          onCostReset={onCostReset}
          onCellCommit={onCellCommit}
          derivedCampaignFee={250}
          feeMonthSum={250 + feeDrift}
          feeDrift={feeDrift}
          extraFeesByMonth={{}}
        />
      </Accordion>
    )
  )
  return { onCostReset, onCellCommit }
}

describe("PlanManualBillingCosts", () => {
  it("shows the auto value under each cell and the bucket totals", () => {
    render(0)
    expect(host.textContent).toContain("Auto: $125.00")
    expect(host.textContent).toContain("Auto: $0.00")
    expect(host.textContent).toContain("$40.00")
    expect(host.textContent).not.toContain("Diff")
  })

  it("shows the fee drift when it is more than rounding", () => {
    render(30)
    expect(host.textContent).toContain("Diff: +$30.00")
  })

  it("resets one bucket and passes a typed cell with its type", () => {
    const { onCostReset, onCellCommit } = render(0)
    const resets = [...host.querySelectorAll("button")].filter((b) => b.textContent === "Reset")
    act(() => resets[1]!.click())
    expect(onCostReset).toHaveBeenCalledWith("adServing")
    cells.find((c) => c.cellKey.rowId === "production" && c.cellKey.monthYear === "September 2026")!.onBlur("75")
    expect(onCellCommit).toHaveBeenCalledWith(1, "production", "75", "production")
    cells.find((c) => c.cellKey.rowId === "fee")!.onBlur("90")
    expect(onCellCommit).toHaveBeenCalledWith(0, "fee", "90", undefined)
  })
})
