/** @vitest-environment jsdom */
/**
 * B44 (C-200; codex_contained_writes retired in FS4): the creative admin landing.
 * New task in Tasks links to /tasks filled in from the client and
 * campaign; the dialog is not rendered and the roster is not read.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const dialogRenders: Array<Record<string, unknown>> = []
const toasts: Array<{ title?: string; description?: string }> = []
vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: (t: { title?: string; description?: string }) => toasts.push(t) }),
}))
vi.mock("@/components/tasks/TaskFormDialog", () => ({
  TaskFormDialog: (props: Record<string, unknown>) => {
    dialogRenders.push(props)
    return null
  },
}))

import { parseTasksComposeParams } from "@/lib/codex/composeLink"
import {
  CreativeAdminLanding,
  buildScreenshotTaskPrefill,
  screenshotTaskComposeHref,
} from "@/components/creative/CreativeAdminLanding"

describe("Creative admin landing containment (B44, C-200)", () => {
  let container: HTMLDivElement
  let root: Root
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    dialogRenders.length = 0
    toasts.length = 0
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === "/api/clients") return { ok: true, json: async () => [{ id: 42, mp_client_name: "Bic" }] }
      if (url === "/api/mediaplans") return { ok: true, json: async () => [] }
      return { ok: true, json: async () => ({ items: [] }) }
    })
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  async function mount() {
    await act(async () => {
      root.render(<CreativeAdminLanding />)
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    const tile = [...container.querySelectorAll("button")].find((el) => el.textContent?.includes("Create screenshots"))
    await act(async () => tile!.click())
  }

  const buttonsText = () => [...document.body.querySelectorAll("button, a")].map((el) => el.textContent?.trim())

  it("New task in Tasks, no task dialog, no roster read", async () => {
    await mount()
    expect(buttonsText()).toContain("New task in Tasks")
    expect(buttonsText()).not.toContain("Create Codex task")
    expect(dialogRenders).toHaveLength(0)
    expect(fetchMock.mock.calls.some((c) => String(c[0]).startsWith("/api/codex"))).toBe(false)
  })

  it("nothing picked: New task in Tasks is a button that asks for a client and campaign, not a link (B44fix R7)", async () => {
    await mount()
    const controls = [...document.body.querySelectorAll("button, a")].filter((el) => el.textContent?.trim() === "New task in Tasks")
    expect(controls).toHaveLength(1)
    expect(controls[0].tagName).toBe("BUTTON")
    expect(controls[0].getAttribute("href")).toBeNull()
    expect(document.body.querySelector('a[href^="/tasks"]')).toBeNull()
    await act(async () => (controls[0] as HTMLButtonElement).click())
    expect(toasts.map((t) => t.title)).toEqual(["Select client and campaign"])
    expect(dialogRenders).toHaveLength(0)
  })

  it("the link carries the screenshot task the dialog would get", () => {
    const prefill = buildScreenshotTaskPrefill({
      clientName: "Bic",
      campaignLabel: "BICAU002 Summer",
      clientId: 42,
      mbaNumber: "BICAU002",
    })
    const parsed = parseTasksComposeParams(new URL(screenshotTaskComposeHref(prefill), "https://app.test").searchParams)
    expect(parsed).toEqual({
      compose: "task",
      prefill: {
        title: "Screenshots requested: Bic/BICAU002 Summer",
        description: "Screenshot request from Creative landing.\nClient: Bic\nCampaign: BICAU002 Summer\nMBA: BICAU002",
        clientId: 42,
        mbaNumber: "BICAU002",
        category: "creative",
      },
      notes: [],
    })
  })

  it("a non-ASCII campaign name reads back whole through the link (B44fix R9)", () => {
    // Campaign names are free text; this one carries a dash (U+2014) and an accent.
    const label = "BICAU002 \u2014 \u00c9t\u00e9 2026"
    const prefill = buildScreenshotTaskPrefill({ clientName: "Bic", campaignLabel: label, clientId: 42, mbaNumber: "BICAU002" })
    const parsed = parseTasksComposeParams(new URL(screenshotTaskComposeHref(prefill), "https://app.test").searchParams)
    expect(parsed.notes).toEqual([])
    expect(parsed.prefill.title).toBe(`Screenshots requested: Bic/${label}`)
    expect(parsed.prefill.description).toContain(`Campaign: ${label}`)
  })

})
