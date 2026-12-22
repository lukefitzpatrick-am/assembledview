/**
 * DP1 (date picker option 2, Q930-Q932): the date field reads typed dates,
 * keeps unreadable text without changing the value, follows outside changes,
 * and opens its calendar with a month strip.
 *
 * @vitest-environment jsdom
 */
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SingleDatePicker } from "@/components/ui/single-date-picker"

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // Radix popper measures; jsdom has no ResizeObserver.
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

function type(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input(), text)
    input().dispatchEvent(new Event("input", { bubbles: true }))
  })
}
function key(k: string) {
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }))
  })
}

describe("SingleDatePicker", () => {
  it("shows dd/mm/yyyy and commits a typed date on Enter", () => {
    const onChange = vi.fn()
    act(() => root.render(<SingleDatePicker value={new Date(2027, 0, 5)} onChange={onChange} />))
    expect(input().value).toBe("05/01/2027")
    type("3/2/27")
    key("Enter")
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]).toEqual([new Date(2027, 1, 3), "enter"])
  })

  it("keeps unreadable text, marks it, and leaves the value alone", () => {
    const onChange = vi.fn()
    act(() => root.render(<SingleDatePicker value={new Date(2027, 0, 5)} onChange={onChange} />))
    type("31/02/2027")
    key("Enter")
    expect(onChange).not.toHaveBeenCalled()
    expect(input().value).toBe("31/02/2027")
    expect(input().getAttribute("aria-invalid")).toBe("true")
  })

  it("clearing the text clears the value; the same day again does not call onChange", () => {
    const onChange = vi.fn()
    act(() => root.render(<SingleDatePicker value={new Date(2027, 0, 5)} onChange={onChange} />))
    type("5 jan 2027")
    key("Enter")
    expect(onChange).not.toHaveBeenCalled()
    type("")
    key("Enter")
    expect(onChange).toHaveBeenCalledWith(undefined, "enter")
  })

  it("follows a value changed from outside", () => {
    let set: (d: Date) => void = () => {}
    function Host() {
      const [v, setV] = useState<Date | undefined>(new Date(2027, 0, 5))
      set = setV
      return <SingleDatePicker value={v} onChange={(d) => setV(d)} />
    }
    act(() => root.render(<Host />))
    act(() => set(new Date(2027, 5, 30)))
    expect(input().value).toBe("30/06/2027")
    type("3/2/27")
    key("Enter")
    expect(input().value).toBe("03/02/2027")
  })

  it("puts the value back when the page refuses the change", () => {
    act(() => root.render(<SingleDatePicker value={new Date(2027, 0, 5)} onChange={() => {}} />))
    type("3/2/27")
    key("Enter")
    expect(input().value).toBe("05/01/2027")
  })

  it("drops the error mark once the text is fixed", () => {
    act(() => root.render(<SingleDatePicker value={null} onChange={() => {}} />))
    type("nonsense")
    key("Enter")
    expect(input().getAttribute("aria-invalid")).toBe("true")
    type("3/2/27")
    expect(input().getAttribute("aria-invalid")).toBeNull()
  })

  it("opens a calendar with a month strip when typing starts", () => {
    act(() => root.render(<SingleDatePicker value={null} onChange={() => {}} />))
    type("3/2/27")
    const dialog = document.querySelector("[role='dialog']")
    expect(dialog).not.toBeNull()
    expect(document.querySelector("[aria-label='Jump to month']")).not.toBeNull()
    expect(document.querySelector("[aria-pressed='true'][aria-label^='February 2027']")).not.toBeNull()
    expect(document.body.textContent).toContain("Wed 3 February 2027")
  })

  it("a Schedule grid cell (burstRange) shows two months, shades the burst and its shortcut sets both ends", () => {
    const onRange = vi.fn()
    act(() =>
      root.render(
        <SingleDatePicker
          value={new Date(2027, 1, 3)}
          onChange={vi.fn()}
          aria-label="Start date, row 1"
          campaignStartDate={new Date(2027, 1, 1)}
          campaignEndDate={new Date(2027, 5, 30)}
          burstRange={{ start: new Date(2027, 1, 3), end: new Date(2027, 1, 20), onRange }}
        />
      )
    )
    act(() => input().click())
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelectorAll('[role="grid"]')).toHaveLength(2)
    const whole = Array.from(dialog.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith("Whole campaign")
    )!
    act(() => whole.click())
    expect(onRange).toHaveBeenCalledWith(new Date(2027, 1, 1), new Date(2027, 5, 30))
  })
})
