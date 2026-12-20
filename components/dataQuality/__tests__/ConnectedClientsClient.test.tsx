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
            {
              clientName: "PGA Australia",
              mbas: [],
              accounts: [{ id: "3390941707", name: "PGA Australia" }],
              lastDay: "2026-12-15",
              rows: 5,
              spend: 3,
              fresh: true,
              assigned: { id: 7, clientId: 41, clientName: "PGA Australia" },
            },
          ],
          notComing: [
            { clientName: "Jayco", mbas: ["jayco023"], lines: 2, arriving: [] },
            { clientName: "PGA Australia", mbas: ["pgaaus014"], lines: 1, arriving: ["PGA Australia"] },
          ],
        }
      : s.key === "vistar"
        ? {
            ...empty(s.key),
            rows: [{ clientName: "Mazda", mbas: ["mazda009"], accounts: [], lastDay: "2026-12-15", rows: 3, spend: 9, fresh: true }],
            notComing: [{ clientName: "Mazda", mbas: ["mazda010"], lines: 1, arriving: [] }],
          }
        : s.key === "dv360"
          ? { ...empty(s.key), rows: [{ clientName: "Boss Engineering", mbas: ["boss007"], accounts: [{ id: null, name: "Boss Engineering AU" }], lastDay: "2026-12-15", rows: 3, spend: 9, fresh: true }] }
          : s.key === "microsoft_ads"
            ? { ...empty(s.key), rows: [{ clientName: "Boss Engineering", mbas: ["boss007"], accounts: [{ id: "180001", name: "Boss Bing" }], lastDay: "2026-12-15", rows: 3, spend: 9, fresh: true }] }
            : s.key === "taboola"
              ? { ...empty(s.key), rows: [{ clientName: "Boss Engineering", mbas: ["boss007"], accounts: [], lastDay: "2026-12-15", rows: 3, spend: 9, fresh: true }] }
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
    expect(rows).toHaveLength(4)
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
    // The id muted beside the name; with no name, the id alone.
    expect(rows[0]!.querySelector("td:nth-of-type(2) .text-muted-foreground")?.textContent).toBe("250-362-3959")
    expect(rows[1]!.querySelector("td:nth-of-type(2)")?.textContent).toBe("111")
  })

  it("names every source's account: Microsoft beside its id, DV360 by advertiser, partner files and Taboola say so", async () => {
    await render()
    const account = (key: string) => section(key).querySelector("tbody tr td:nth-of-type(2)")!
    expect(account("microsoft_ads").textContent).toBe("Boss Bing 180001")
    expect(account("microsoft_ads").querySelector(".text-muted-foreground")?.textContent).toBe("180001")
    expect(account("dv360").textContent).toBe("Boss Engineering AU")
    expect(account("vistar").textContent).toBe("Partner file")
    expect(account("taboola").textContent).toBe("–")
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

  it("an unmatched account offers Assign client; an assigned one shows its client with Change", async () => {
    await render()
    const rows = [...section("google_ads").querySelectorAll("tbody tr")]
    const assign = rows[2]!.querySelector("th button")!
    expect(assign.textContent).toBe("Assign client")
    expect(assign.getAttribute("aria-label")).toBe("Assign a client to 999")
    expect(rows[3]!.querySelector("th")?.textContent).toContain("PGA Australia")
    expect(rows[3]!.querySelector("th button")?.getAttribute("aria-label")).toBe("Change the client for PGA Australia 339-094-1707")
    expect(rows[3]!.querySelector("td")?.textContent).toBe("Not matched to a plan")
    // Matched rows and sources with no account have no button.
    expect(rows[0]!.querySelector("button")).toBeNull()
    expect(section("taboola").querySelector("tbody button")).toBeNull()
    expect(section("google_ads").textContent).toContain("Data is arriving on PGA Australia, not linked to a plan line yet")
  })

  it("Assign client opens the dialog and saves to the client's Platform accounts", async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        if (url === "/api/clients") return { ok: true, status: 200, json: async () => [{ id: 41, mp_client_name: "PGA Australia" }] }
        if (url.startsWith("/api/clients/")) return { ok: true, status: 201, json: async () => ({}) }
        return { ok: true, status: 200, json: async () => PAYLOAD }
      }),
    )
    await render()
    await act(async () => {
      ;(section("google_ads").querySelectorAll("tbody tr")[3]!.querySelector("th button") as HTMLButtonElement).click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.body.textContent).toContain("Change the client")
    expect(document.body.textContent).toContain("Google Ads account PGA Australia 339-094-1707")
    // Remove client deactivates the saved row only.
    const remove = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Remove client") as HTMLButtonElement
    await act(async () => {
      remove.click()
    })
    const patch = calls.find((c) => c.init?.method === "PATCH")!
    expect(patch.url).toBe("/api/clients/41/platform-accounts")
    expect(JSON.parse(String(patch.init!.body))).toEqual({ id: 7, active: false })
    expect(calls.some((c) => c.init?.method === "POST")).toBe(false)
  })

  it("says so when the read fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    await render()
    expect(container.textContent).toContain("Couldn't read the connected clients from Snowflake")
  })
})
