/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

const back = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back, push: vi.fn() }),
  usePathname: () => "/scopes-of-work/create",
}))

import { useUnsavedChangesPrompt } from "../use-unsaved-changes-prompt"

describe("UX2 useUnsavedChangesPrompt, browser back then Leave", () => {
  it("lets the back navigation through instead of asking again", () => {
    let api!: ReturnType<typeof useUnsavedChangesPrompt>
    function Probe() {
      api = useUnsavedChangesPrompt(true)
      return null
    }
    const host = document.createElement("div")
    const root = createRoot(host)
    act(() => root.render(<Probe />))

    act(() => window.dispatchEvent(new PopStateEvent("popstate")))
    expect(api.isOpen).toBe(true)

    act(() => api.confirmNavigation())
    expect(back).toHaveBeenCalledTimes(1)
    // The popstate router.back() causes must not reopen the prompt.
    act(() => window.dispatchEvent(new PopStateEvent("popstate")))
    expect(api.isOpen).toBe(false)

    // The next back (still on the page) asks again.
    act(() => window.dispatchEvent(new PopStateEvent("popstate")))
    expect(api.isOpen).toBe(true)
    act(() => root.unmount())
  })
})
