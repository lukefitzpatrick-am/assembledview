/**
 * DP3 (Q935): `DateInput` stands in for a browser date box: a yyyy-MM-dd
 * string in and out, with min and max still enforced.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DateInput } from "@/components/ui/date-input"

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= function () {}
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

describe("DateInput", () => {
  it("shows the string as dd/mm/yyyy and gives back yyyy-MM-dd", () => {
    const onValueChange = vi.fn()
    act(() => root.render(<DateInput aria-label="Due" value="2027-02-03" onValueChange={onValueChange} />))
    expect(input().value).toBe("03/02/2027")
    typeAndEnter("5/2/27")
    expect(onValueChange).toHaveBeenCalledWith("2027-02-05")
    typeAndEnter("")
    expect(onValueChange).toHaveBeenLastCalledWith("")
  })

  it("lets a typed date past max through for the page to check, as a browser box did", () => {
    const onValueChange = vi.fn()
    act(() =>
      root.render(<DateInput aria-label="Due" value="" max="2027-02-10" onValueChange={onValueChange} />)
    )
    typeAndEnter("11/2/2027")
    expect(onValueChange).toHaveBeenCalledWith("2027-02-11")
  })

  it("unreadable text fails the form's own check", () => {
    act(() => root.render(<DateInput aria-label="Due" required value="" onValueChange={vi.fn()} />))
    typeAndEnter("31/02/2027")
    expect(input().validity.valid).toBe(false)
  })
})
