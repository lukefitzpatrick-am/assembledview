/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { SlideOver } from "../SlideOver"

function mount(dirty: boolean) {
  const onOpenChange = vi.fn()
  const host = document.createElement("div")
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => {
    root.render(
      <SlideOver open dirty={dirty} onOpenChange={onOpenChange} title="Client details">
        <p>form</p>
      </SlideOver>,
    )
  })
  const pressEscape = () =>
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
  const unmount = () => {
    act(() => root.unmount())
    host.remove()
  }
  return { onOpenChange, pressEscape, unmount }
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined

describe("UX2 SlideOver unsaved edits", () => {
  it("closes straight away when nothing is unsaved", () => {
    const m = mount(false)
    m.pressEscape()
    expect(m.onOpenChange).toHaveBeenCalledWith(false)
    m.unmount()
  })

  it("asks before closing with unsaved edits; Keep editing stays, Discard closes", async () => {
    const m = mount(true)
    m.pressEscape()
    expect(m.onOpenChange).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain("Discard unsaved changes?")

    await act(async () => button("Keep editing")?.click())
    expect(m.onOpenChange).not.toHaveBeenCalled()

    m.pressEscape()
    await act(async () => button("Discard")?.click())
    expect(m.onOpenChange).toHaveBeenCalledWith(false)
    m.unmount()
  })
})
