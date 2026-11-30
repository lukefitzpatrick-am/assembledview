/**
 * S3 phase 2 A1: one plan form for both pages. Create's header names, every
 * channel flag off, and Save's header check (C-354) that shows messages
 * without stopping the save.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { PLAN_CHANNEL_FORM_FLAG } from "../planChannels"
import { planFormDefaults, usePlanForm } from "../usePlanForm"

let host: HTMLDivElement
let root: Root
let plan: ReturnType<typeof usePlanForm>

function mount(mode: "create" | "edit") {
  function Probe() {
    plan = usePlanForm(mode)
    return null
  }
  act(() => root.render(<Probe />))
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

describe("planFormDefaults", () => {
  it("uses create's header names on both pages and turns every channel off", () => {
    for (const mode of ["create", "edit"] as const) {
      const values = planFormDefaults(mode) as Record<string, unknown>
      expect(values.mp_client_name).toBe("")
      expect(values.mba_number).toBe("")
      expect("mp_clientname" in values || "mbanumber" in values).toBe(false)
      for (const flag of Object.values(PLAN_CHANNEL_FORM_FLAG)) expect(values[flag]).toBe(false)
      expect(values.mp_fixedfee).toBe(false)
    }
  })

  it("starts create at plan 1 and leaves edit's plan number for the load", () => {
    expect(planFormDefaults("create").mp_plannumber).toBe("1")
    expect(planFormDefaults("edit").mp_plannumber).toBe("")
  })
})

describe("showHeaderIssues", () => {
  it("puts each header message under its field, and clears one as the planner fixes it", async () => {
    mount("edit")
    expect(plan.form.getFieldState("mp_client_name").error).toBeUndefined()
    await act(async () => {
      await plan.showHeaderIssues()
    })
    const message = (name: "mp_client_name" | "mp_campaignstatus" | "mp_campaignname" | "mp_clientcontact") =>
      plan.form.getFieldState(name).error?.message
    expect(message("mp_client_name")).toBe("Client name is required")
    // A save does not need a status, so Save shows none for it.
    expect(message("mp_campaignstatus")).toBeUndefined()
    expect(message("mp_campaignname")).toBe("Campaign name is required")
    expect(message("mp_clientcontact")).toBe("Client contact is required")
    await act(async () => {
      // A field's own change, as typing sends it: no forced validation.
      await plan.form.register("mp_client_name").onChange({ target: { name: "mp_client_name", value: "Acme" }, type: "change" })
    })
    expect(plan.form.getFieldState("mp_client_name").error).toBeUndefined()
    expect(plan.form.getFieldState("mp_campaignname").error?.message).toBe("Campaign name is required")
  })

  it("shows the date order message on the end date, even with the rest of the header empty", async () => {
    mount("create")
    await act(async () => {
      plan.form.setValue("mp_campaigndates_start", new Date(2026, 11, 20))
      plan.form.setValue("mp_campaigndates_end", new Date(2026, 10, 15))
      await plan.showHeaderIssues()
    })
    expect(plan.form.getFieldState("mp_campaigndates_end").error?.message).toBe("End date must be on or after the start date")
  })

  it("names a cleared date in words", async () => {
    mount("create")
    await act(async () => {
      plan.form.setValue("mp_campaigndates_start", undefined as unknown as Date)
      await plan.showHeaderIssues()
    })
    expect(plan.form.getFieldState("mp_campaigndates_start").error?.message).toBe("Start date is required")
  })

  it("finds nothing on a complete header", async () => {
    mount("create")
    await act(async () => {
      plan.form.setValue("mp_client_name", "Acme")
      plan.form.setValue("mp_campaignname", "Summer")
      plan.form.setValue("mp_clientcontact", "Sam")
      await plan.showHeaderIssues()
    })
    expect(Object.keys(plan.form.control._formState.errors)).toEqual([])
  })
})
