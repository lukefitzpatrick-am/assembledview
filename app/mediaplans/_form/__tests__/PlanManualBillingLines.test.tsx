/**
 * C-280 R2: the billing window's line sections are one component on both
 * plan pages. A client-pays line's cells are read only, a typed cell goes to
 * the page as a line edit, and the subtotal lines up under the month columns.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Accordion } from "@/components/ui/accordion"
import type { BillingMonth } from "@/lib/billing/types"

type CellProps = { disabled?: boolean; onCommit: (raw: string) => void; cellKey: { monthYear: string } }
const cells: CellProps[] = []
vi.mock("@/components/billing/ManualBillingSpreadsheetLineItemInput", () => ({
  ManualBillingSpreadsheetLineItemInput: (props: CellProps) => {
    cells.push(props)
    return <span>cell</span>
  },
}))

const { PlanManualBillingLines } = await import("../PlanManualBillingLines")

const LINE = "billing-search::L1"
const month = (monthYear: string): BillingMonth =>
  ({
    monthYear,
    mediaTotal: "$0.00",
    feeTotal: "$0.00",
    totalAmount: "$0.00",
    adservingTechFees: "$0.00",
    production: "$0.00",
    mediaCosts: { search: "$100.00" },
    lineItems: {
      search: [
        {
          id: LINE,
          header1: "Google",
          header2: "Brand",
          monthlyAmounts: { "August 2026": 100, "September 2026": 50 },
          totalAmount: 150,
          totalAdServingAmount: 7,
          billingMode: "auto",
        },
      ],
    },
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

function render(clientPays: boolean, onCellCommit = vi.fn(), showAdServingTotal?: boolean) {
  act(() =>
    root.render(
      <Accordion type="multiple" value={["manual-billing-mp_search"]}>
        <PlanManualBillingLines
          mediaTypes={[
            { name: "mp_search", label: "Search", component: {} },
            { name: "mp_radio", label: "Radio", component: {} },
          ]}
          mediaFlags={{ mp_search: true, mp_radio: false }}
          months={[month("August 2026"), month("September 2026")]}
          setMonths={vi.fn()}
          formatter={new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })}
          scopeLines={[{ lineItemId: LINE, flags: { clientPaysForMedia: clientPays } }]}
          showAdServingTotal={showAdServingTotal}
          onResetLine={vi.fn()}
          onPreBillToggle={vi.fn()}
          setLineBillingMode={vi.fn()}
          onCellCommit={onCellCommit}
        />
      </Accordion>
    )
  )
  return onCellCommit
}

describe("PlanManualBillingLines", () => {
  it("shows enabled channels only, with the schedule headings and both totals", () => {
    render(false)
    expect(host.textContent).toContain("Search")
    expect(host.textContent).not.toContain("Radio")
    expect(host.textContent).toContain("Targeting")
    expect(host.textContent).toContain("Ad Serving Total")
    expect(host.textContent).toContain("$7.00")
    expect(host.querySelector("tfoot td")?.getAttribute("colspan")).toBe("5")
  })

  it("passes a typed cell to the page as a line edit with its month", () => {
    const onCellCommit = render(false)
    // September is the line's balancing month (the last), so August takes the typing.
    const aug = cells.find((c) => c.cellKey.monthYear === "August 2026")!
    expect(aug.disabled).toBe(false)
    aug.onCommit("80")
    expect(onCellCommit).toHaveBeenCalledWith(0, "search", LINE, "August 2026", "80")
  })

  it("leaves out the ad serving column where the page's lines carry none (create)", () => {
    render(false, vi.fn(), false)
    expect(host.textContent).not.toContain("Ad Serving Total")
    expect(host.querySelectorAll("thead th").length).toBe(5 + 2 + 1)
  })

  it("makes a client-pays line read only", () => {
    const onCellCommit = render(true)
    expect(cells.every((c) => c.disabled)).toBe(true)
    cells[0]!.onCommit("80")
    expect(onCellCommit).not.toHaveBeenCalled()
  })
})
