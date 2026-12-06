/**
 * Q84 (C-332, C-335 to C-339): the shared container's screen details the
 * old bespoke containers had. A bonus line's summary reads "bonus" and a
 * package inclusions line "package inclusions" (not "deliverables"); the
 * header has the "One card per line" hint; the line count is right-aligned
 * from `sm`. Display only: the save path is pinned by the goldens.
 *
 * @vitest-environment jsdom
 */
import "@/lib/testing/melbourneZone"

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { resetWeekStartsOnStore } from "@/lib/mediaplan/useWeekStartsOn"

vi.mock("@/contexts/MediaPlanContext", () => ({
  useMediaPlanContext: () => ({ mbaNumber: "tst001", setMbaNumber: () => {} }),
}))

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getPublishersForSearch: async () => [{ id: 1, publisher_name: "Google" }],
}))

const { default: SearchContainer } = await import(
  "@/components/media-containers/SearchContainer"
)

const noop = () => {}

function line(n: number, buyType: string, qty: number) {
  return {
    line_item_id: `tst001SE${n}`,
    line_item: n,
    platform: "Google",
    buy_type: buyType,
    bursts: [
      { budget: "0", buyAmount: "0", startDate: "2026-01-05", endDate: "2026-01-31", calculatedValue: qty },
    ],
  }
}

describe("shared container header and summary labels (Q84)", () => {
  let host: HTMLDivElement
  let root: Root

  beforeAll(() => {
    if (!("ResizeObserver" in globalThis)) {
      ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
  })

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    window.localStorage.clear()
    resetWeekStartsOnStore()
    host = document.createElement("div")
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it("labels bonus and package inclusions lines and shows the one-card hint", async () => {
    act(() => {
      root.render(
        <SearchContainer
          clientId="client-1"
          feesearch={10}
          onTotalMediaChange={noop}
          onBurstsChange={noop}
          onInvestmentChange={noop}
          onLineItemsChange={noop}
          onMediaLineItemsChange={noop}
          campaignStartDate={new Date(2026, 0, 5)}
          campaignEndDate={new Date(2026, 2, 31)}
          campaignBudget={0}
          campaignId=""
          mediaTypes={[]}
          initialLineItems={[line(1, "bonus", 300), line(2, "package_inclusions", 40)]}
        />,
      )
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400))
    })

    const text = host.textContent ?? ""
    expect(text).toContain("300 bonus")
    expect(text).toContain("40 package inclusions")
    expect(text).not.toContain("300 deliverables")
    expect(text).toContain("One card per line - or switch to Schedule grid for week quantities.")

    const count = [...host.querySelectorAll("span")].find((s) =>
      /^\d+ line items?$/.test(s.textContent?.trim() ?? ""),
    )
    expect(count?.textContent?.trim()).toBe("2 line items")
    expect(count?.className).toContain("sm:text-right")
  }, 30_000)
})
