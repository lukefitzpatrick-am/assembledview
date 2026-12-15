import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { TaskEstimateChip } from "../TaskEstimateChip"

describe("TaskEstimateChip", () => {
  it("shows a set estimate, or the type's default marked est.", () => {
    expect(renderToStaticMarkup(<TaskEstimateChip minutes={90} withDefault />)).toContain("1h 30m")
    const fallback = renderToStaticMarkup(<TaskEstimateChip minutes={null} category="creative" withDefault />)
    expect(fallback).toContain("3h est.")
    expect(renderToStaticMarkup(<TaskEstimateChip minutes={null} />)).toBe("")
  })
})
