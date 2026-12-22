/**
 * DP4 (Q935): `MonthField` stands in for a browser month box: a yyyy-MM
 * string in and out, typed or picked, with min kept.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MonthField } from "@/components/ui/month-field"

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const input = () => container.querySelector("input") as HTMLInputElement
function typeAndEnter(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input(), text)
    input().dispatchEvent(new Event("input", { bubbles: true }))
  })
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
}

describe("MonthField", () => {
  it("shows the month in words and gives back yyyy-MM for typed text", () => {
    const onValueChange = vi.fn()
    act(() => root.render(<MonthField aria-label="Month" value="2027-02" onValueChange={onValueChange} />))
    expect(input().value).toBe("Feb 2027")
    typeAndEnter("3/27")
    expect(onValueChange).toHaveBeenLastCalledWith("2027-03")
    typeAndEnter("")
    expect(onValueChange).toHaveBeenLastCalledWith("")
  })

  it("a click opens the months but keeps focus in the box, so typing then Enter saves", () => {
    const onValueChange = vi.fn()
    act(() => root.render(<MonthField aria-label="Month" value="" onValueChange={onValueChange} />))
    act(() => input().focus())
    act(() => input().click())
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.activeElement).toBe(input())
    typeAndEnter("02/2027")
    expect(onValueChange).toHaveBeenLastCalledWith("2027-02")
  })

  it("keeps unreadable text marked and fails the form check; min greys out early months, and picks from the month buttons", () => {
    const onValueChange = vi.fn()
    const y = new Date().getFullYear()
    act(() =>
      root.render(<MonthField aria-label="Month" value="" min={`${y}-02`} onValueChange={onValueChange} />)
    )
    typeAndEnter("Janu 20x7")
    expect(onValueChange).not.toHaveBeenCalled()
    expect(input().getAttribute("aria-invalid")).toBe("true")
    expect(input().validity.valid).toBe(false)
    act(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })))
    const jan = document.querySelector(`button[aria-label="Jan ${y}"]`) as HTMLButtonElement
    expect(jan.disabled).toBe(true)
    act(() => (document.querySelector(`button[aria-label="Apr ${y}"]`) as HTMLButtonElement).click())
    expect(onValueChange).toHaveBeenLastCalledWith(`${y}-04`)
  })
})
