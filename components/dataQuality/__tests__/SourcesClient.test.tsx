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

const line = (lineItemId: string, mba = "they001", client = "The Y") => ({
  client, mba, campaignName: "Summer", startDate: "2026-12-01", endDate: "2026-12-31", lineItemId,
  lineChannel: "social", platform: "Meta", publisher: null, site: null, market: "VIC", buyingDemo: "P18+", buyType: "cpm", targeting: "Lookalike buyers",
})
const PLAN_LINES = [line("boss007sm1", "boss007", "Boss Engineering"), line("they001sm1"), line("they001sm2")]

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
    {
      channel: "Search - Google Ads", platformEntityId: "555", name: "ad group 1", campaignName: "Search - Australia", account: "2503623959",
      firstDate: "2026-12-01", lastDate: "2026-12-14", spend: 4, impressions: 90, currentLineItemId: null,
      suggestion: { kind: "none", mba: null, lineItemId: null, action: "No suggestion" },
    },
  ],
  unmatchedError: false,
  clientNames: { they001: "The Y" },
  accountNames: { "2503623959": "Boss Engineering AU" },
  startedPlanned: [{ mbaNumber: "jayco023", clientName: "Jayco", campaignName: "Camper Tent", startDate: "2026-11-30" }],
  ignored: [
    {
      id: 7, channel: "Search", platformEntityId: "999", name: "old brand test", reason: "Client's own account",
      ignoredBy: "a@am.test", ignoredAt: "2026-12-10 09:00:00+00", restoredBy: null, restoredAt: null,
    },
  ],
}

describe("SourcesClient", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("plan-lines") ? { lines: PLAN_LINES } : PAYLOAD) })))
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

  it("puts the month over the day numbers and links past relabels", async () => {
    await render()
    const months = [...container.querySelectorAll("thead tr:first-child th[colspan]")].map((th) => th.textContent)
    expect(months).toEqual(["December 2026"])
    expect(container.querySelector("a[href='/data-quality/relabel?tab=log']")?.textContent).toBe("Past relabels and undo")
  })

  it("labels a search account group by the account's name, not its id", async () => {
    await render()
    await act(async () => rowOf("Google Ads")!.querySelector("button")!.click())
    const summary = container.querySelector("section[aria-labelledby='dq-source-panel'] details summary")!
    expect(summary.textContent).toContain("Boss Engineering AU")
    expect(summary.textContent).not.toContain("2503623959")
  })

  it("Q563: lists plans started but still Planned, each linking to its plan", async () => {
    await render()
    const section = container.querySelector("section[aria-labelledby='dq-started-planned']")!
    expect(section.textContent).toContain("Jayco · Camper Tent")
    expect(section.querySelector("a")?.getAttribute("href")).toBe("/mediaplans/mba/jayco023/edit")
  })

  it("counters filter the rows", async () => {
    await render()
    const missing = [...container.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent?.includes("Missing or late"))!
    expect(missing.textContent).toContain("1")
    await act(async () => (missing as HTMLButtonElement).click())
    expect(missing.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1)
  })

  it("opens a source's unmatched names with a filled-in link dialog and a not-landed warning", async () => {
    await render()
    const meta = rowOf("Meta")!.querySelector("button")!
    await act(async () => meta.click())
    const panel = container.querySelector("section[aria-labelledby='dq-source-panel']")!
    // One group (The Y), open by default, with its count on the header.
    const group = panel.querySelector("details")!
    expect(group.open).toBe(true)
    expect(group.querySelector("summary")!.textContent).toContain("The Y")
    expect(group.querySelector("summary")!.textContent).toContain("1 name")
    expect(panel.textContent).toContain("socia")
    expect(panel.textContent).toContain("they001sm1")
    expect(panel.textContent).toContain("has not fully landed")
    // Linked in place (Luke 15 Dec): client, plan and line pickers start on the suggestion; the full relabel page one link away.
    const linkButton = [...panel.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Link to plan line"))!
    await act(async () => linkButton.click())
    await act(async () => { await Promise.resolve() })
    const dialog = document.body.querySelector("[role='dialog']")!
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u) === "/api/data-quality/plan-lines?channel=Social%20-%20Meta")).toBe(true)
    expect([...dialog.querySelectorAll("[role='combobox']")].map((b) => b.textContent)).toEqual([
      "The Y", "THEY001 · Summer (2026-12-01 to 2026-12-31)", "they001sm1 · Meta · VIC · P18+ · CPM",
    ])
    // The picked line's detail, targeting included, sits under the picker (Luke 15 Dec).
    expect(dialog.textContent).toContain("Targeting: Lookalike buyers")
    const more = [...dialog.querySelectorAll("a")].find((a) => a.textContent?.startsWith("More options"))!
    expect(more.getAttribute("href")).toBe("/data-quality/relabel?mba=they001&line=they001sm1&channel=Social+-+Meta&entity=123")
  })

  it("Link to plan line: checks, then links all of the name's delivery and drops it from the list", async () => {
    await render()
    await act(async () => rowOf("Meta")!.querySelector("button")!.click())
    const linkButton = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Link to plan line"))!
    await act(async () => linkButton.click())
    await act(async () => { await Promise.resolve() })
    const preview = { lineItemId: "they001sm1", mbaNumber: "they001", daysMoving: 3, spendMoving: 12.5, warnings: [], blocks: [], state: "apply" }
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true, status: 200,
      json: async () => (url.includes("preview") ? { preview } : url.includes("rename-sheet") ? { items: [] } : { lines: [] }),
    }))
    vi.stubGlobal("fetch", fetchMock)
    const form = document.body.querySelector("[role='dialog'] form") as HTMLFormElement
    await act(async () => form.requestSubmit())
    expect(document.body.querySelector("[role='dialog']")!.textContent).toContain("3 days and $12.50 move to they001sm1")
    await act(async () => form.requestSubmit())
    const apply = fetchMock.mock.calls.find(([u]) => String(u).includes("apply")) as unknown as [string, RequestInit]
    expect(JSON.parse(String(apply[1].body))).toMatchObject({ channel: "Social - Meta", platformEntityId: "123", lineItemId: "they001sm1", dateFrom: null, acknowledgeWarnings: true })
    expect(container.querySelector("section[aria-labelledby='dq-source-panel']")!.textContent).not.toContain("socia")
  })

  it("Link to plan line: says so when the plan lines don't load", async () => {
    await render()
    await act(async () => rowOf("Meta")!.querySelector("button")!.click())
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    const linkButton = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Link to plan line"))!
    await act(async () => linkButton.click())
    await act(async () => { await Promise.resolve() })
    expect(document.body.querySelector("[role='dialog'] [role='alert']")?.textContent).toContain("The plan lines didn't load")
  })

  it("Not ours, ignore: needs a reason, hides the name and lists it with Restore (Q464)", async () => {
    await render()
    await act(async () => rowOf("Meta")!.querySelector("button")!.click())
    const ignore = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Not ours, ignore"))!
    await act(async () => ignore.click())
    const form = document.body.querySelector("[role='dialog'] form") as HTMLFormElement
    await act(async () => form.requestSubmit())
    expect(document.body.querySelector("[role='dialog']")!.textContent).toContain("Say why this name is not ours")

    const fetchMock = vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ ignored: { ...PAYLOAD.ignored[0], id: 8, channel: "Social - Meta", platformEntityId: "123", name: "socia", reason: "Not our client" } }),
    }))
    vi.stubGlobal("fetch", fetchMock)
    const area = form.querySelector("textarea")!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Not our client")
      area.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => form.requestSubmit())
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("/api/data-quality/ignored")
    expect(JSON.parse(String(init.body))).toEqual({ channel: "Social - Meta", platformEntityId: "123", name: "socia", reason: "Not our client" })
    expect(container.querySelector("section[aria-labelledby='dq-source-panel']")!.textContent).not.toContain("socia")
    const list = container.querySelector("section[aria-labelledby='dq-ignored']")!
    expect(list.textContent).toContain("socia")
    expect(list.textContent).toContain("old brand test")
    expect([...list.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Restore socia", "Restore old brand test"])
  })
})
