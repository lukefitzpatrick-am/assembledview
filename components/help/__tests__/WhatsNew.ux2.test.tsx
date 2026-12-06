/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const staff = { value: true }
vi.mock("next/navigation", () => ({ usePathname: () => "/mediaplans/create" }))
vi.mock("@/contexts/AuthContext", () => ({ useIsAdmin: () => staff.value }))

import { HelpPanel } from "@/components/help/Help"
import { setClientFeatureSnapshot } from "@/lib/features/client"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("UX2 What's new in Help", () => {
  let host: HTMLDivElement
  let unmount: () => void

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-10T00:00:00Z"))
    setClientFeatureSnapshot({ in_app_help: true })
    localStorage.clear()
  })
  afterEach(() => {
    unmount()
    host.remove()
    setClientFeatureSnapshot(null)
    vi.useRealTimers()
  })

  function render() {
    host = document.createElement("div")
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<HelpPanel />))
    unmount = () => act(() => root.unmount())
  }
  const helpButton = () => host.querySelector("button")!

  it("staff: a dot until the panel is opened, then the notes, and no dot next time", () => {
    staff.value = true
    render()
    expect(helpButton().textContent).toContain("new changes to read")
    act(() => helpButton().click())
    expect(document.body.textContent).toContain("What's new")
    expect(document.body.textContent).toContain("Schedule ingest has moved")
    expect(helpButton().textContent).not.toContain("new changes to read")
    unmount()
    host.remove()
    render()
    expect(helpButton().textContent).not.toContain("new changes to read")
  })

  it("clients (or an admin viewing as one): no dot and no notes", () => {
    staff.value = false
    render()
    expect(helpButton().textContent).not.toContain("new changes to read")
    act(() => helpButton().click())
    expect(document.body.textContent).not.toContain("What's new")
  })
})
