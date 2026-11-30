/**
 * M4: AVA's reply text must never pick a page action by name. Only the
 * structured patch (set listed fields, then the page's own save button) and
 * the line-items load reach the page.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const src = readFileSync(join(process.cwd(), "components", "ChatWidget.tsx"), "utf8")

describe("AVA page actions", () => {
  it("never dispatches an action named in the reply or the response body", () => {
    expect(src).not.toMatch(/actions\?\.\[[^\]]*\.action\b/)
    expect(src).not.toMatch(/"action" in parsed/)
  })
})
