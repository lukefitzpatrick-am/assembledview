/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.fn()
const toast = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }))

import type { RozChangeRow } from "@/lib/siteWatch/store"
import { RozReviewTable } from "../RozReviewTable"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
Element.prototype.scrollIntoView ??= () => {}

const row = (over: Partial<RozChangeRow>): RozChangeRow => ({
  key: "0".repeat(32),
  siteId: 1,
  site: "Malaysia Airlines",
  url: "https://www.malaysiaairlines.com/",
  pages: 1,
  pageList: ["https://www.malaysiaairlines.com/"],
  scans: 14,
  category: "technical",
  field: "canonical",
  severity: "critical",
  firstSeen: "2026-12-01T19:10:00Z",
  lastSeen: "2026-12-14T19:10:00Z",
  before: "https://www.malaysiaairlines.com/",
  after: "https://www.malaysiaaviationgroup.com.my/",
  diff: null,
  seen: false,
  seenBy: null,
  seenAt: null,
  ...over,
})

describe("RozReviewTable (Q417 option 1)", () => {
  let el: HTMLDivElement
  let root: Root
  beforeEach(() => {
    el = document.createElement("div")
    document.body.appendChild(el)
    root = createRoot(el)
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ids: [7, 8] }), { status: 200 })))
  })
  afterEach(() => {
    act(() => root.unmount())
    el.remove()
    vi.unstubAllGlobals()
    refresh.mockReset()
    toast.mockReset()
  })

  const rows = [row({}), row({ key: "1".repeat(32), field: "title", severity: "high", before: "Home", after: "Summer" })]
  const render = (mode: "review" | "seen" = "review") =>
    act(() => root.render(<RozReviewTable rows={rows} siteNames={{ 1: "Malaysia Airlines" }} strips={{}} mode={mode} />))

  it("shows each change in plain words with Mark seen in the last column", () => {
    render()
    expect(el.textContent).toContain("main address given to Google now points to malaysiaaviationgroup.com.my instead of malaysiaairlines.com")
    expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Mark seen")).toHaveLength(2)
  })

  it("Enter opens the detail with Open the page and Copy for the client; S marks seen, hides the row and offers Undo", async () => {
    render()
    const first = el.querySelector<HTMLTableRowElement>("tbody tr[tabindex='0']")!
    await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    expect(el.textContent).toContain("Copy for the client")
    expect(el.querySelector("a[target='_blank']")?.getAttribute("rel")).toBe("noopener noreferrer")
    await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true })))
    const call = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!
    expect(call[0]).toBe("/api/site-watch/changes/seen")
    expect(JSON.parse(String(call[1].body))).toMatchObject({ siteId: 1, field: "canonical", severity: "critical", upTo: "2026-12-14T19:10:00Z" })
    expect(el.textContent).not.toContain("main address given")
    expect(toast.mock.calls[0]![0]).toMatchObject({ title: "Marked seen" })
    expect(refresh).toHaveBeenCalled()
  })

  it("collapses clients: with two clients both start closed, with counts and Mark all seen; opening one shows its rows", async () => {
    const two = [...rows, row({ key: "2".repeat(32), siteId: 2, site: "Krusty Krab", field: "title", severity: "medium", before: "A", after: "B" })]
    act(() => root.render(<RozReviewTable rows={two} siteNames={{ 1: "Malaysia Airlines", 2: "Krusty Krab" }} strips={{}} mode="review" />))
    expect(el.textContent).toContain("Malaysia Airlines2 changes")
    expect(el.textContent).not.toContain("main address given")
    expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Mark all seen")).toHaveLength(2)
    const openKrusty = el.querySelector<HTMLButtonElement>("button[aria-label='Open Krusty Krab']")!
    await act(async () => openKrusty.click())
    expect(el.textContent).toContain('changed from "A" to "B"')
    expect(el.textContent).not.toContain("main address given")
    const picker = [...el.querySelectorAll<HTMLButtonElement>("button[role='combobox']")].find((b) => b.textContent?.includes("All clients"))!
    expect(picker.textContent).toContain("All clients")
    await act(async () => picker.click())
    const item = [...document.querySelectorAll<HTMLElement>("[cmdk-item]")].find((i) => i.textContent === "Krusty Krab (1)")!
    expect(item).toBeTruthy()
    await act(async () => item.click())
    expect(el.textContent).not.toContain("Malaysia Airlines2 changes")
    expect(el.textContent).toContain('changed from "A" to "B"')
  })

  it("Ctrl+S does not mark seen, and the Seen tab shows who marked it instead of the button", async () => {
    render()
    const first = el.querySelector<HTMLTableRowElement>("tbody tr[tabindex='0']")!
    await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true })))
    expect(fetch).not.toHaveBeenCalled()
    act(() => root.render(<RozReviewTable rows={[row({ seen: true, seenBy: "Sandy C", seenAt: "2026-12-15T00:00:00Z" })]} siteNames={{}} strips={{}} mode="seen" />))
    expect(el.textContent).toContain("Seen by Sandy C")
    expect(el.textContent).not.toContain("Mark seen")
  })
})
