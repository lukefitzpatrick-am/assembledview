/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { HomeDataNotices } from "../HomeDataNotices"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/features/client", () => ({ clientFeatureOn: () => true }))

const plan = (mbaNumber: string, clientName: string, campaignName: string) => ({ mbaNumber, clientName, campaignName, startDate: "2026-12-01" })

describe("HomeDataNotices", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  async function render(body: unknown, ok = true) {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })))
    await act(async () => root.render(<HomeDataNotices />))
    await act(async () => {
      await Promise.resolve()
    })
  }

  it("names up to three started but still Planned plans, with the missing sources note", async () => {
    await render({ missing: [{ label: "Meta" }], startedPlanned: [plan("jayco023", "Jayco", "Camper Tent")] })
    const notes = [...container.querySelectorAll("[role='note']")].map((n) => n.textContent)
    expect(notes[0]).toContain("Missing data today: Meta.")
    expect(notes[1]).toContain("Started but still marked Planned, so not paced: Jayco · Camper Tent.")
    expect(container.querySelectorAll("a[href='/data-quality/sources']")).toHaveLength(2)
  })

  it("counts them when there are more than three", async () => {
    await render({ missing: [], startedPlanned: ["a", "b", "c", "d"].map((m) => plan(m, "C", m)) })
    expect(container.textContent).toContain("4 plans have started but are still marked Planned")
    expect(container.textContent).not.toContain("Missing data")
  })

  it("shows nothing when there is nothing to say", async () => {
    await render({ missing: [], startedPlanned: [] })
    expect(container.innerHTML).toBe("")
  })

  it("shows nothing when the read fails", async () => {
    await render({ missing: [{ label: "Meta" }], startedPlanned: [plan("jayco023", "Jayco", "Camper Tent")] }, false)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(container.innerHTML).toBe("")
  })
})
