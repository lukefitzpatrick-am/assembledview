/**
 * DP2 (Q933-Q934): a burst's start and end are one field. Each typed box saves
 * on Enter, a pick sets start then end, and a shortcut sets both.
 *
 * @vitest-environment jsdom
 */
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DateRangeField } from "@/components/ui/date-range-field"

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

const box = (name: "Start" | "End") =>
  container.querySelector(`input[aria-label^="${name} date"]`) as HTMLInputElement

function type(el: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(el, text)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
function key(el: HTMLInputElement, k: string) {
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }))
  })
}
const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement | null
function click(el: Element | null | undefined) {
  act(() => {
    ;(el as HTMLElement).click()
  })
}
const button = (text: string) =>
  Array.from(dialog()!.querySelectorAll("button")).find((b) => b.textContent?.startsWith(text))

function Harness(props: { onStart: (d?: Date) => void; onEnd: (d?: Date) => void; start?: Date; end?: Date }) {
  const [start, setStart] = useState<Date | undefined>(props.start)
  const [end, setEnd] = useState<Date | undefined>(props.end)
  return (
    <DateRangeField
      start={start}
      end={end}
      onStartChange={(d) => {
        props.onStart(d)
        setStart(d)
      }}
      onEndChange={(d) => {
        props.onEnd(d)
        setEnd(d)
      }}
      startInputProps={{ "aria-label": "Start date, burst 1" }}
      endInputProps={{ "aria-label": "End date, burst 1" }}
      campaignStartDate={new Date(2027, 1, 1)}
      campaignEndDate={new Date(2027, 5, 30)}
    />
  )
}

describe("DateRangeField", () => {
  it("types start then end: Enter on start moves to end and saves each once", () => {
    const onStart = vi.fn()
    const onEnd = vi.fn()
    act(() => root.render(<Harness onStart={onStart} onEnd={onEnd} />))
    type(box("Start"), "3/2/27")
    key(box("Start"), "Enter")
    expect(onStart).toHaveBeenCalledWith(new Date(2027, 1, 3))
    expect(document.activeElement).toBe(box("End"))
    type(box("End"), "28/2/2027")
    key(box("End"), "Enter")
    expect(onEnd).toHaveBeenCalledWith(new Date(2027, 1, 28))
    expect(box("Start").value).toBe("03/02/2027")
    expect(box("End").value).toBe("28/02/2027")
  })

  it("keeps unreadable text marked and leaves the value alone", () => {
    const onEnd = vi.fn()
    act(() => root.render(<Harness onStart={vi.fn()} onEnd={onEnd} end={new Date(2027, 1, 28)} />))
    type(box("End"), "31/02/2027")
    key(box("End"), "Enter")
    expect(onEnd).not.toHaveBeenCalled()
    expect(box("End").getAttribute("aria-invalid")).toBe("true")
  })

  it("Whole campaign sets both ends in one click", () => {
    const onStart = vi.fn()
    const onEnd = vi.fn()
    act(() => root.render(<Harness onStart={onStart} onEnd={onEnd} />))
    type(box("Start"), "3")
    expect(dialog()).not.toBeNull()
    click(button("Whole campaign"))
    expect(onStart).toHaveBeenLastCalledWith(new Date(2027, 1, 1))
    expect(onEnd).toHaveBeenLastCalledWith(new Date(2027, 5, 30))
    expect(box("End").value).toBe("30/06/2027")
  })

  it("with focus in the End box a clicked day sets the end, and a later start keeps the saved end", () => {
    const onStart = vi.fn()
    const onEnd = vi.fn()
    act(() =>
      root.render(
        <Harness onStart={onStart} onEnd={onEnd} start={new Date(2027, 2, 1)} end={new Date(2027, 2, 31)} />
      )
    )
    click(box("Start"))
    act(() => box("End").focus())
    const day = (n: string) =>
      Array.from(dialog()!.querySelectorAll('[role="grid"]')[0].querySelectorAll<HTMLButtonElement>("button[name='day']")).find(
        (b) => b.textContent === n
      )
    click(day("15"))
    expect(onEnd).toHaveBeenLastCalledWith(new Date(2027, 2, 15))
    expect(onStart).not.toHaveBeenCalled()
  })

  it("a pick sets the start, then the end, on a two month calendar", () => {
    const onStart = vi.fn()
    const onEnd = vi.fn()
    act(() =>
      root.render(
        <Harness onStart={onStart} onEnd={onEnd} start={new Date(2027, 2, 1)} end={new Date(2027, 2, 31)} />
      )
    )
    click(box("Start"))
    const grids = dialog()!.querySelectorAll('[role="grid"]')
    expect(grids).toHaveLength(2)
    const day = (n: string) =>
      Array.from(grids[0].querySelectorAll<HTMLButtonElement>("button[name='day']")).find(
        (b) => b.textContent === n
      )
    click(day("10"))
    expect(onStart).toHaveBeenLastCalledWith(new Date(2027, 2, 10))
    expect(onEnd).not.toHaveBeenCalled()
    expect(dialog()!.textContent).toContain("Wed 10 March 2027 to Wed 31 March 2027, 22 days")
    click(day("20"))
    expect(onEnd).toHaveBeenLastCalledWith(new Date(2027, 2, 20))
  })
})
