/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Announcer } from "@/components/ui/announcer"
import { SourcesClient } from "../SourcesClient"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const days = (n: number) =>
  Array.from({ length: 8 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, "0")}`, rows: n, matchedRows: n, impressions: 1, spend: 1 }))

const PAYLOAD = {
  now: { ymd: "2026-12-15", year: 2026, month: 12, day: 15, hour: 10, minute: 2, weekday: 2 },
  sources: [
    // Synced today, nothing live, no rows: quiet, never missing (Luke's Reddit point).
    { key: "reddit", days: [], syncedAt: "2026-12-15 04:00", liveLines: 0, lastFile: null },
    // Not synced, live lines, past 07:00: missing.
    { key: "meta", days: days(10).slice(0, 7), syncedAt: "2026-12-14 06:40", liveLines: 5, lastFile: null },
    { key: "google_ads", days: days(10), syncedAt: "2026-12-15 05:48", liveLines: 40, lastFile: null },
  ],
  unmatched: [
    {
      channel: "Social - Meta", platformEntityId: "123", name: "socia", campaignName: "The Y", account: null,
      firstDate: "2026-12-01", lastDate: "2026-12-14", spend: 12.5, impressions: 900, currentLineItemId: "socia",
      suggestion: { kind: "relabel", mba: "they001", lineItemId: "they001sm1", action: "Relabel to they001sm1" },
    },
  ],
  unmatchedError: false,
}

describe("SourcesClient", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => PAYLOAD })))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.body.innerHTML = ""
    vi.unstubAllGlobals()
  })

  async function render() {
    await act(async () => {
      root.render(
        <>
          <Announcer />
          <SourcesClient />
        </>,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
  }

  const rowOf = (label: string) =>
    [...container.querySelectorAll("tbody tr")].find((tr) => tr.querySelector("th")?.textContent?.includes(label))

  it("reads a quiet source as synced with nothing running, and a silent live source as missing", async () => {
    await render()
    expect(rowOf("Reddit")?.textContent).toContain("Synced, nothing running")
    expect(rowOf("Meta")?.textContent).toContain("Missing")
    expect(rowOf("Google Ads")?.textContent).toContain("On time")
  })

  it("counters filter the rows", async () => {
    await render()
    const missing = [...container.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent?.includes("Missing or late"))!
    expect(missing.textContent).toContain("1")
    await act(async () => (missing as HTMLButtonElement).click())
    expect(missing.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1)
  })

  it("opens a source's unmatched names with a filled-in relabel link and a not-landed warning", async () => {
    await render()
    const meta = rowOf("Meta")!.querySelector("button")!
    await act(async () => meta.click())
    const panel = container.querySelector("section[aria-labelledby='dq-source-panel']")!
    expect(panel.textContent).toContain("socia")
    expect(panel.textContent).toContain("they001sm1")
    expect(panel.textContent).toContain("has not fully landed")
    const link = panel.querySelector("a")!
    expect(link.getAttribute("href")).toBe("/data-quality/relabel?mba=they001&line=they001sm1&channel=Social+-+Meta&entity=123")
  })
})
