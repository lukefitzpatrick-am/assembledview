/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { UnmappedDeliveryTab } from "../UnmappedDeliveryTab"

function row(over: Record<string, unknown>) {
  return {
    channel: "Social - Meta",
    platformEntityId: "1",
    name: "Old ad set",
    campaignName: "PGA Tour",
    account: null,
    firstDate: "2026-11-10",
    lastDate: "2026-11-22",
    spend: 100,
    impressions: 1000,
    currentLineItemId: null,
    suggestion: { kind: "add_line", mba: "pgaaus015", lineItemId: null, action: "Add the line id." },
    ...over,
  }
}

const DELIVERY = {
  windowDays: 30,
  rows: [
    row({}),
    row({ platformEntityId: "2", name: "New ad set", firstDate: "2026-11-21" }),
  ],
}

describe("UnmappedDeliveryTab (S5)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-23T01:00:00Z")) // 23 Nov, Melbourne
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => DELIVERY })),
    )
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function settle() {
    await act(async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve()
    })
  }

  const buttons = () => [...container.querySelectorAll("button")]

  it("no age column and no supplier note (the unmatched delivery queue was retired, Q562)", async () => {
    act(() => {
      root.render(<UnmappedDeliveryTab mbaFilter="" onRelabel={() => {}} />)
    })
    await settle()
    expect(container.textContent).toContain("Old ad set")
    expect(container.textContent).not.toContain("Days unmatched")
    expect(buttons().some((b) => b.textContent === "Copy supplier note")).toBe(false)
    expect(container.querySelector('[role="status"]')).toBeNull()
  })

  it("S5fix (H1): a match row links to Match for its MBA and has no Relabel button to pre-fill", async () => {
    const onRelabel = vi.fn()
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          windowDays: 30,
          rows: [row({ currentLineItemId: "hartm0011", suggestion: { kind: "match", mba: "hartm001", lineItemId: "hartm0011", action: "Check it on Match." } })],
        }),
      })),
    )
    act(() => {
      root.render(<UnmappedDeliveryTab mbaFilter="" onRelabel={onRelabel} />)
    })
    await settle()
    const link = container.querySelector("tbody a") as HTMLAnchorElement
    expect(link.getAttribute("href")).toBe("/data-quality/relabel?mba=hartm001")
    expect(link.getAttribute("aria-label")).toBe("Open Match for hartm001")
    expect(container.textContent).toContain("Check on Match")
    expect(container.textContent).not.toContain("Not on plan")
    expect(buttons().some((b) => b.textContent === "Relabel")).toBe(false)
    expect(onRelabel).not.toHaveBeenCalled()
  })

  it("S5fix (L1): the action cell is the bare Relabel button", async () => {
    act(() => {
      root.render(<UnmappedDeliveryTab mbaFilter="" onRelabel={() => {}} />)
    })
    await settle()
    for (const tr of container.querySelectorAll("tbody tr")) {
      const cell = tr.lastElementChild!
      expect(cell.children).toHaveLength(1)
      expect(cell.firstElementChild!.tagName).toBe("BUTTON")
    }
  })
})
