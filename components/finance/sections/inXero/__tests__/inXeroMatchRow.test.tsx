/**
 * In Xero row actions + section order (Q876, Q878).
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { InXeroMatchRow } from "../InXeroMatchRow"
import { InXeroOutcomeList } from "../InXeroOutcomeSection"
import type { InXeroRow } from "@/lib/finance/xeroCampaignMonth"

function row(partial: Partial<InXeroRow> & Pick<InXeroRow, "key" | "status">): InXeroRow {
  return {
    campaign: "BIC001",
    clientId: 1,
    clientName: "BIC",
    month: "2026-10",
    avCents: 291_666,
    xeroCents: 300_000,
    gapCents: 8_334,
    reason: "One invoice (INV-1), $83.34 over.",
    nextStep: "Check INV-1 against the plan's Oct 2026 billing.",
    canAdopt: true,
    recordKeys: ["media:BIC001:2026-10"],
    invoices: [
      {
        xeroInvoiceId: "x-1",
        invoiceNumber: "INV-1",
        status: "PAID",
        issueDate: "2026-10-31",
        subTotalCents: 300_000,
        xeroUrl: "https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=x-1",
      },
    ],
    ...partial,
  }
}

const handlers = {
  candidates: [],
  onAdopt: () => undefined,
  onDispute: () => undefined,
  onExplain: () => undefined,
  onAssign: () => undefined,
}

function primaryLabel(container: HTMLElement): string | null {
  const slot = container.querySelector('[data-row-action-slot="primary"]')
  if (!slot) return null
  const btn = slot.querySelector("button")
  return btn?.textContent?.replace(/\s+/g, " ").trim() ?? slot.textContent?.trim() ?? null
}

describe("InXeroMatchRow", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it("one invoice against one record: Adopt Xero figure, with the reason in words", () => {
    act(() => {
      root.render(<InXeroMatchRow row={row({ key: "d", status: "small_gap" })} busy={false} {...handlers} />)
    })
    expect(primaryLabel(container)).toBe("Adopt Xero figure")
    expect(container.textContent).toContain("One invoice (INV-1), $83.34 over.")
    expect(container.textContent).toContain("INV-1 · Paid · $3,000.00")
  })

  it("several invoices: no Adopt, Mark explained instead (Q878)", () => {
    act(() => {
      root.render(<InXeroMatchRow row={row({ key: "m", status: "differs", canAdopt: false })} busy={false} {...handlers} />)
    })
    expect(primaryLabel(container)).toBe("Mark explained")
  })

  it("an invoice with no campaign offers Assign, no Adopt or Mark explained", () => {
    act(() => {
      root.render(
        <InXeroMatchRow row={row({ key: "n", status: "no_campaign", campaign: null, canAdopt: false, recordKeys: [] })} busy={false} {...handlers} />,
      )
    })
    expect(container.querySelector('[data-row-action-slot="primary"]')).toBeNull()
    expect(container.querySelector("[data-in-xero-assign]")).not.toBeNull()
  })
})

describe("InXeroOutcomeList sections", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it("acts first, small gaps and agreement folded last", () => {
    const rows = [
      row({ key: "a", status: "agrees" }),
      row({ key: "s", status: "small_gap" }),
      row({ key: "n", status: "not_in_xero" }),
      row({ key: "d", status: "differs" }),
    ]
    act(() => {
      root.render(<InXeroOutcomeList rows={rows} busyKey={null} {...handlers} />)
    })
    const sections = [...container.querySelectorAll("[data-outcome-section]")].map((el) => el.getAttribute("data-outcome-section"))
    expect(sections).toEqual(["differs", "not_in_xero", "small_gap", "agrees"])
    expect(container.querySelector('[data-outcome-section="agrees"]')?.getAttribute("data-collapsed")).toBe("true")
    expect(container.querySelector('[data-outcome-section="differs"]')?.getAttribute("data-collapsed")).toBe("false")
  })
})
