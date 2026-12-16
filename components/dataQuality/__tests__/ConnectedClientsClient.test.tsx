/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SOURCES } from "@/lib/dataQuality/sourceArrival"
import { ConnectedClientsClient } from "../ConnectedClientsClient"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const empty = (key: string) => {
  const def = SOURCES.find((s) => s.key === key)!
  return { key, label: def.label, via: def.via, rows: [], notComing: [] }
}

const PAYLOAD = {
  now: { ymd: "2026-12-16", year: 2026, month: 12, day: 16, hour: 10, minute: 2, weekday: 3 },
  liveLinesError: false,
  sources: SOURCES.map((s) =>
    s.key === "google_ads"
      ? {
          ...empty(s.key),
          rows: [
            { clientName: "Boss Engineering", mbas: ["boss007"], accounts: [{ id: "2503623959", name: "Boss AU" }], lastDay: "2026-12-15", rows: 120, spend: 55.5, fresh: true },
            { clientName: "The Y", mbas: ["they001", "they002"], accounts: [{ id: "111", name: null }], lastDay: "2026-12-03", rows: 4, spend: 1, fresh: false },
            { clientName: null, mbas: [], accounts: [{ id: "999", name: null }], lastDay: "2026-12-15", rows: 2, spend: 0, fresh: true },
          ],
          notComing: [{ clientName: "Jayco", mbas: ["jayco023"], lines: 2 }],
        }
      : s.key === "vistar"
        ? { ...empty(s.key), notComing: [{ clientName: "Mazda", mbas: ["mazda010"], lines: 1 }] }
        : empty(s.key),
  ),
}

describe("ConnectedClientsClient", () => {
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
      root.render(<ConnectedClientsClient />)
    })
    await act(async () => {
      await Promise.resolve()
    })
  }

  const section = (key: string) => container.querySelector(`section[aria-labelledby='dq-connected-${key}']`)!

  it("shows the Sources and Connected clients tabs, this one current", async () => {
    await render()
    const tabs = [...container.querySelectorAll("nav[aria-label='Data quality views'] a")]
    expect(tabs.map((a) => a.textContent)).toEqual(expect.arrayContaining(["Sources", "Connected clients"]))
    expect(tabs.find((a) => a.textContent === "Connected clients")?.getAttribute("aria-current")).toBe("page")
    expect(tabs.find((a) => a.textContent === "Sources")?.getAttribute("href")).toBe("/data-quality/sources")
  })

  it("renders a table per source with client, plans, account, status in words, rows and spend", async () => {
    await render()
    const google = section("google_ads")
    expect(google.querySelector("h2")?.textContent).toContain("Google Ads")
    expect(google.querySelector("h2")?.textContent).toContain("Fivetran")
    const rows = [...google.querySelectorAll("tbody tr")]
    expect(rows).toHaveLength(3)
    expect(rows[0]!.textContent).toContain("Boss Engineering")
    expect(rows[0]!.textContent).toContain("BOSS007")
    expect(rows[0]!.textContent).toContain("Boss AU")
    expect(rows[0]!.textContent).toContain("250-362-3959")
    expect(rows[0]!.textContent).toContain("Up to date")
    expect(rows[0]!.textContent).toContain("120")
    expect(rows[1]!.textContent).toContain("THEY001, THEY002")
    expect(rows[1]!.textContent).toContain("Last in 3 Dec")
    expect(rows[2]!.textContent).toContain("Not matched to a plan")
    expect(section("tiktok").textContent).toContain("Nothing in the last 30 days")
    expect(section("vistar").querySelector("h2")?.textContent).toContain("Email file")
  })

  it("lists live clients with nothing coming through, with the hint for how the source comes in", async () => {
    await render()
    expect(section("google_ads").textContent).toContain("Live, nothing coming through")
    expect(section("google_ads").textContent).toContain("Jayco")
    expect(section("google_ads").textContent).toContain("2 live lines")
    expect(section("google_ads").textContent).toContain("Check the account is connected in Fivetran")
    expect(section("vistar").textContent).toContain("Check the partner is still emailing the report")
  })

  it("Find a client filters every table by client name or plan", async () => {
    await render()
    const input = container.querySelector("input#dq-clients-find") as HTMLInputElement
    const type = async (value: string) =>
      act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
        setter.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    await type("they002")
    expect([...section("google_ads").querySelectorAll("tbody tr")].map((r) => r.querySelector("th")?.textContent)).toEqual(["The Y"])
    expect(section("google_ads").textContent).not.toContain("Jayco")
    expect(section("vistar").textContent).toContain("No client here matches your search")
    await type("mazda")
    expect(section("vistar").textContent).toContain("Mazda")
    expect(section("google_ads").querySelectorAll("tbody tr")).toHaveLength(0)
  })

  it("says so when the read fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    await render()
    expect(container.textContent).toContain("Couldn't read the connected clients from Snowflake")
  })
})
