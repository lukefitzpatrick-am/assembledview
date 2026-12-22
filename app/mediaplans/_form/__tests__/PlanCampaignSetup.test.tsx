/**
 * S3 A2.1: Campaign setup is one section on both pages. The page supplies
 * the client field and create's planner targets; the rest renders the same.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Form } from "@/components/ui/form"

import { PlanCampaignSetup } from "../PlanCampaignSetup"
import { usePlanForm } from "../usePlanForm"

let host: HTMLDivElement
let root: Root
let plan: ReturnType<typeof usePlanForm>

function mount(mode: "create" | "edit", extra: { onDatesPreset?: () => void; planNumber?: string } = {}) {
  function Probe() {
    plan = usePlanForm(mode)
    return (
      <Form {...plan.form}>
        <PlanCampaignSetup
          mode={mode}
          form={plan.form}
          clientField={<div data-testid="client-slot">client</div>}
          afterBudget={mode === "create" ? <div data-testid="targets">targets</div> : null}
          status={{ mbaNumber: "ACM001", persisted: mode === "edit", startDate: undefined, endDate: undefined }}
          planVersionFallback={mode === "create" ? "1" : "7"}
          onDatesPreset={extra.onDatesPreset}
        />
      </Form>
    )
  }
  act(() => root.render(<Probe />))
}

const text = () => host.textContent ?? ""

beforeEach(() => {
  // Radix popper measures; jsdom has no ResizeObserver.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= function () {}
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("PlanCampaignSetup", () => {
  it("renders every header field and the page's slots in order", () => {
    mount("create")
    const labels = [
      "client",
      "Campaign Name",
      "Brand",
      "Campaign Status",
      "Client Contact",
      "PO Number",
      "Campaign dates",
      "Campaign Budget",
      "targets",
      "MBA Identifier",
      "MBA Number",
      "Media Plan Version",
    ]
    let at = -1
    for (const label of labels) {
      const next = text().indexOf(label, at + 1)
      expect(next, label).toBeGreaterThan(at)
      at = next
    }
    for (const id of ["campaign-setup", "builder-section-campaign", "builder-field-campaign-dates", "builder-field-campaign-budget"]) {
      expect(host.querySelector(`#${id}`), id).not.toBeNull()
    }
  })

  it("marks only create's section as a create step and words the read-only fields per page", () => {
    mount("create")
    expect(host.querySelector("#campaign-setup")?.hasAttribute("data-create-step")).toBe(true)
    expect(text()).toContain("generated based on the MBA Identifier")
    expect(text()).toContain("This is the media plan version.")
    act(() => root.unmount())
    root = createRoot(host)
    mount("edit")
    expect(host.querySelector("#campaign-setup")?.hasAttribute("data-create-step")).toBe(false)
    expect(text()).toContain("generated when the campaign is saved")
    expect(text()).toContain("This is the media plan version you are editing.")
    expect(host.querySelector('[data-testid="targets"]')).toBeNull()
  })

  it("shows the plan number, else the page's fallback", () => {
    mount("edit")
    expect(text()).toContain("Media Plan Version7")
    act(() => plan.form.setValue("mp_plannumber", "3"))
    expect(text()).toContain("Media Plan Version3")
  })

  it("a date preset in the dates popup sets both dates and runs the page's extra step", () => {
    const onDatesPreset = vi.fn()
    mount("edit", { onDatesPreset })
    expect(host.querySelector('[role="group"][aria-label="Campaign dates"]')).not.toBeNull()
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Open calendar"]')!.click())
    const preset = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent === "This month"
    )
    expect(preset).not.toBeUndefined()
    act(() => preset!.click())
    expect(onDatesPreset).toHaveBeenCalledTimes(1)
    expect(plan.form.getValues("mp_campaigndates_start")).toBeInstanceOf(Date)
    expect(plan.form.getValues("mp_campaigndates_end")).toBeInstanceOf(Date)
  })

  it("shows Save's header messages under the shared fields", async () => {
    mount("create")
    await act(async () => {
      await plan.showHeaderIssues()
    })
    expect(text()).toContain("Campaign name is required")
    expect(text()).toContain("Client contact is required")
  })
})
