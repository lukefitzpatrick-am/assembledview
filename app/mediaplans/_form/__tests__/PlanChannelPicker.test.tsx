/**
 * S3 A2.2: the channel picker is one component on both pages. A switch
 * per channel, a chip per channel that is on, and the page's step after a
 * channel is switched on (edit's partial MBA notice).
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PlanChannelPicker } from "../PlanChannelPicker"
import { usePlanForm } from "../usePlanForm"

let host: HTMLDivElement
let root: Root
let plan: ReturnType<typeof usePlanForm>

const CHANNELS = [
  { name: "mp_fixedfee", label: "Fixed Fee" },
  { name: "mp_television", label: "Television" },
  { name: "mp_search", label: "Search" },
  { name: "mp_production", label: "Production" },
]

function mount(onChannelEnabled?: (flag: string) => void) {
  function Probe() {
    plan = usePlanForm("create")
    return <PlanChannelPicker form={plan.form} channels={CHANNELS} onChannelEnabled={onChannelEnabled} />
  }
  act(() => root.render(<Probe />))
}

/** The chip buttons before the "+ Add media type" trigger. */
function chipLabels(): string[] {
  const buttons = [...host.querySelectorAll("button")].map((b) => b.textContent ?? "")
  return buttons.slice(0, buttons.indexOf("+ Add media type"))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("PlanChannelPicker", () => {
  it("heads Step 02 and shows a chip only for each channel that is on, in the page's order", () => {
    mount()
    expect(host.textContent).toContain("Channel allocation")
    expect(chipLabels()).toEqual([])
    act(() => {
      plan.form.setValue("mp_production", true)
      plan.form.setValue("mp_television", true)
    })
    expect(chipLabels()).toEqual(["Television", "Production"])
  })

  it("lists a switch per channel, skipping Fixed fee, and a switch turns its flag on", () => {
    const onChannelEnabled = vi.fn()
    mount(onChannelEnabled)
    act(() => {
      ;[...host.querySelectorAll("button")].find((b) => b.textContent === "+ Add media type")!.click()
    })
    const switches = [...document.querySelectorAll<HTMLElement>('[role="switch"]')]
    const names = switches.map((s) => document.getElementById(s.getAttribute("aria-labelledby") ?? "")?.textContent)
    expect(names).toEqual(["Television", "Search", "Production"])
    act(() => switches[1].click())
    expect(plan.form.getValues("mp_search")).toBe(true)
    expect(onChannelEnabled).toHaveBeenCalledWith("mp_search")
    act(() => switches[1].click())
    expect(plan.form.getValues("mp_search")).toBe(false)
    expect(onChannelEnabled).toHaveBeenCalledTimes(1)
  })
})
