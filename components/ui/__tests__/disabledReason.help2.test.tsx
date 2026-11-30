/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { Button } from "../button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "../dropdown-menu"

describe("HELP2 Button disabledReason", () => {
  it("disabled with a reason: the reason is visible text the button points at", () => {
    const html = renderToStaticMarkup(
      <Button disabled disabledReason="No MBA number on billing rows" aria-describedby="other">
        Edit
      </Button>,
    )
    const id = /<span id="([^"]+)"[^>]*>No MBA number on billing rows<\/span>/.exec(html)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`aria-describedby="other ${id}"`)
    expect(html).not.toContain("title=")
  })

  it("enabled, or no reason, or asChild: just the button", () => {
    for (const el of [
      <Button key="a" disabledReason="why">Go</Button>,
      <Button key="b" disabled>Go</Button>,
      <Button key="c" asChild disabled disabledReason="why">
        <a href="/x">Go</a>
      </Button>,
    ]) {
      const html = renderToStaticMarkup(el)
      expect(html).not.toContain("why")
      expect(html).not.toContain("aria-describedby")
    }
  })

  it("the wrapper takes the classes that place the button in its row", () => {
    const html = renderToStaticMarkup(
      <Button className="h-8 w-full shrink-0 sm:w-auto" disabled disabledReason="why">Go</Button>,
    )
    const wrapper = /^<span class="([^"]*)"/.exec(html)?.[1] ?? ""
    expect(wrapper.split(" ")).toEqual(expect.arrayContaining(["w-full", "shrink-0", "sm:w-auto"]))
    expect(wrapper).not.toContain("h-8")
  })
})

describe("HELP2 DropdownMenuItem disabledReason", () => {
  function render(disabled: boolean): string {
    const host = document.createElement("div")
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => {
      root.render(
        <DropdownMenu open modal={false}>
          <DropdownMenuContent>
            <DropdownMenuItem disabled={disabled} disabledReason="Publish first">
              Download MBA
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>,
      )
    })
    const text = document.querySelector('[role="menuitem"]')?.textContent ?? ""
    act(() => root.unmount())
    host.remove()
    return text
  }

  it("shows the reason as a second line only while disabled", () => {
    expect(render(true)).toBe("Download MBAPublish first")
    expect(render(false)).toBe("Download MBA")
  })
})
