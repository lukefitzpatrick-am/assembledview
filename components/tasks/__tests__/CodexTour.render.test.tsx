/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"

const features = vi.hoisted(() => ({ on: {} as Record<string, boolean> }))
vi.mock("@/lib/features/client", () => ({ clientFeatureOn: (key: string) => features.on[key] === true }))

import { CODEX_TOUR_KEY, CodexTour, CodexTourCard } from "../CodexTour"

const noop = () => undefined

afterEach(() => {
  features.on = {}
  window.localStorage.clear()
  document.body.innerHTML = ""
})

async function mount() {
  const el = document.createElement("div")
  document.body.appendChild(el)
  await act(async () => {
    createRoot(el).render(<CodexTour />)
  })
  return el
}

describe("CodexTour", () => {
  it("shows a step with its count, Show me, and Done on the last", () => {
    const first = renderToStaticMarkup(<CodexTourCard step={0} onBack={noop} onNext={noop} onClose={noop} />)
    expect(first).toContain("step 1 of 4")
    expect(first).toContain("Show me")
    expect(first).toContain("Next")
    expect(first).not.toContain("Back")
    const last = renderToStaticMarkup(<CodexTourCard step={3} onBack={noop} onNext={noop} onClose={noop} />)
    expect(last).toContain("Done")
    expect(last).toContain("Back")
  })

  it("shows nothing with the switch off", async () => {
    expect((await mount()).innerHTML).toBe("")
  })

  it("shows once; Skip stores it and it stays away", async () => {
    features.on = { codex_onboarding: true }
    const el = await mount()
    expect(el.textContent).toContain("step 1 of 4")
    await act(async () => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Skip the tour"]')!.click()
    })
    expect(el.innerHTML).toBe("")
    expect(window.localStorage.getItem(CODEX_TOUR_KEY)).toBe("1")
    expect((await mount()).innerHTML).toBe("")
  })
})
