/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { MyWorkTabs } from "../MyWorkTabs"

describe("Whose tasks (B42, Codex redesign)", () => {
  it("shows the four choices with the picked one on", () => {
    const html = renderToStaticMarkup(<MyWorkTabs value="assigned_by" onChange={() => {}} />)
    expect(html).toContain("Assigned to me")
    expect(html).toContain("Assigned by me")
    expect(html).toContain("Following")
    expect(html).toContain("Everyone")
    expect(html.match(/data-state="on"/g)?.length).toBe(1)
  })

  it("shows none on for an older filter the four don't cover", () => {
    const html = renderToStaticMarkup(<MyWorkTabs value={null} onChange={() => {}} />)
    expect(html).not.toContain('data-state="on"')
  })
})
