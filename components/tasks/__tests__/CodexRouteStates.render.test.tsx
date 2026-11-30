/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { CodexLoading, CodexRouteError } from "../CodexRouteStates"

describe("Codex route states", () => {
  it("loading names what is loading for screen readers", () => {
    const html = renderToStaticMarkup(<CodexLoading label="Loading the task" />)
    expect(html).toContain("Loading the task")
    expect(html).toContain('aria-busy="true"')
  })

  it("error offers Try again, a way back and the reference", () => {
    const err = Object.assign(new Error("boom"), { digest: "abc123" })
    const html = renderToStaticMarkup(
      <CodexRouteError error={err} reset={() => undefined} title="This project couldn't load" backHref="/tasks?tab=projects" backLabel="Back to projects" />,
    )
    expect(html).toContain("This project couldn&#x27;t load")
    expect(html).toContain("Try again")
    expect(html).toContain('href="/tasks?tab=projects"')
    expect(html).toContain("abc123")
    expect(html).not.toContain("boom")
  })
})
