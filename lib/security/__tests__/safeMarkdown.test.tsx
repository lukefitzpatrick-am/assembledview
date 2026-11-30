/** M3: the client brain panel renders stored markdown with no images and safe links only. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import { describe, expect, it } from "vitest"

import { UNTRUSTED_MARKDOWN_PROPS } from "@/lib/security/safeMarkdown"

describe("untrusted markdown", () => {
  it("drops images and unsafe links", () => {
    const md = "![x](https://evil.example/p.png?d=1) [a](javascript:alert(1)) [b](https://ok.example)"
    const html = renderToStaticMarkup(createElement(ReactMarkdown, { ...UNTRUSTED_MARKDOWN_PROPS, disallowedElements: [...UNTRUSTED_MARKDOWN_PROPS.disallowedElements] }, md))
    expect(html).not.toContain("<img")
    expect(html).not.toContain("evil.example")
    expect(html).not.toContain("javascript:")
    expect(html).toContain('href="https://ok.example"')
  })

  it("the client brain panel uses it", () => {
    const src = readFileSync(join(process.cwd(), "components/dashboard/ClientBrainPanel.tsx"), "utf8")
    expect(src).toMatch(/UNTRUSTED_MARKDOWN_PROPS/)
  })
})
