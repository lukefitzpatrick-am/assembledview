/**
 * S3 batch 8: with `card_package_quantity` on, a package line's card shows
 * an input that writes the burst's calculatedValue; off it stays read-only.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { useForm, type UseFormReturn } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { CpcFamilyBurstCalculatedField } from "@/components/media-containers/burst-calculated-fields"
import { Form, FormField } from "@/components/ui/form"

let host: HTMLDivElement
let root: Root
let form: UseFormReturn<any>

function mount(typed: boolean, buyType = "package") {
  function Probe() {
    form = useForm({
      defaultValues: { items: [{ buyType, budgetIncludesFees: false, bursts: [{ budget: "5000", buyAmount: "250", calculatedValue: 0 }] }] },
    })
    return (
      <Form {...form}>
        <FormField
          control={form.control}
          name={"items.0.bursts.0.calculatedValue"}
          render={({ field }) => (
            <CpcFamilyBurstCalculatedField
              form={form}
              itemsKey="items"
              lineItemIndex={0}
              burstIndex={0}
              field={field}
              feePct={0}
              variant="ooh"
              packageQuantityTyped={typed}
            />
          )}
        />
      </Form>
    )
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

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

describe("package quantity on the card (S3)", () => {
  it("on: a named input saves the typed quantity as the burst's deliverables", () => {
    mount(true)
    const input = host.querySelector("input")!
    expect(input.readOnly).toBe(false)
    expect(input.getAttribute("aria-label")).toMatch(/burst 1, line 1$/)
    type(input, "12")
    // A number, as a saved quantity loads, so the expert grid import keeps it.
    expect(form.getValues("items.0.bursts.0.calculatedValue")).toBe(12)
    type(input, "")
    expect(form.getValues("items.0.bursts.0.calculatedValue")).toBe("")
  })

  it("off: the quantity is read-only, as before", () => {
    mount(false)
    expect(host.querySelector("input")!.readOnly).toBe(true)
  })

  it("on: other buy types are unchanged", () => {
    mount(true, "cpm")
    expect(host.querySelector("input")!.readOnly).toBe(true)
  })
})
