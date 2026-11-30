/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { RowExpandButton } from "../RowExpandButton"

describe("UX2 RowExpandButton", () => {
  it("is a named button that toggles once, without also firing the row's click", () => {
    const onToggle = vi.fn()
    const onRow = vi.fn()
    const host = document.createElement("div")
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => {
      root.render(
        <table>
          <tbody>
            <tr onClick={onRow}>
              <td>
                <RowExpandButton expanded={false} onToggle={onToggle} label="ad groups" />
              </td>
            </tr>
          </tbody>
        </table>,
      )
    })
    const button = host.querySelector("button")!
    expect(button.getAttribute("aria-expanded")).toBe("false")
    expect(button.getAttribute("aria-label")).toBe("Show ad groups")
    act(() => button.click())
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onRow).not.toHaveBeenCalled()
    act(() => root.unmount())
    host.remove()
  })
})
