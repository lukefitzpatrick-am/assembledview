/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { PlatformAccountsSection } from "../PlatformAccountsSection"

describe("PlatformAccountsSection web platforms", () => {
  it("offers Google Analytics 4 and Search Console (the switch is retired)", () => {
    const html = renderToStaticMarkup(<PlatformAccountsSection clientId={1} />)
    expect(html).toContain("Platform accounts")
    const choices = html.match(/data-platform-choices="([^"]*)"/)?.[1] ?? ""
    expect(choices.split(" ")).toContain("ga4")
    expect(choices.split(" ")).toContain("gsc")
    expect(choices).toContain("meta_ads")
  })
})
