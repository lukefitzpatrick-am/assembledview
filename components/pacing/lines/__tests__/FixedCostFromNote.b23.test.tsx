/** @vitest-environment jsdom */
/**
 * B23 FC11 and FC12 on the redesigned Pacing: a dated fixed-cost line shows
 * the "Fixed cost from" note, for admins only. No date: no note, no key.
 */
import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

let admin = true
vi.mock("@/contexts/AuthContext", () => ({ useIsAdmin: () => admin }))

import { FixedCostFromNote } from "@/components/pacing/lines/LineParts"
import { lineCardFromProgrammatic, lineCardFromSocial } from "@/lib/pacing/channel/lineCardModel"
import { LINE_AS_OF, programmaticFixture, socialFixture } from "@/lib/pacing/channel/__tests__/fixtures"

describe("fixed cost from note on Pacing lines", () => {
  it("programmatic and social lines carry the date only when the row has one", () => {
    const dated = lineCardFromProgrammatic(programmaticFixture({ fixedCostMedia: true, fixedCostFrom: "2026-09-15" }), LINE_AS_OF)
    expect(dated.fixedCostFrom).toBe("2026-09-15")
    const plain = lineCardFromProgrammatic(programmaticFixture({ fixedCostMedia: true }), LINE_AS_OF)
    expect("fixedCostFrom" in plain).toBe(false)
    const social = lineCardFromSocial(socialFixture({ fixedCostMedia: true, fixedCostFrom: "2026-09-15" }), LINE_AS_OF)
    expect(social.fixedCostFrom).toBe("2026-09-15")
  })

  it("admins see the note; others don't; no date, no note", () => {
    const line = lineCardFromProgrammatic(programmaticFixture({ fixedCostMedia: true, fixedCostFrom: "2026-09-15" }), LINE_AS_OF)
    admin = true
    expect(renderToStaticMarkup(<FixedCostFromNote line={line} />)).toContain(
      "Fixed cost from 15 Sep 2026. Earlier days show actual delivery.",
    )
    admin = false
    expect(renderToStaticMarkup(<FixedCostFromNote line={line} />)).toBe("")
    admin = true
    const plain = lineCardFromProgrammatic(programmaticFixture({ fixedCostMedia: true }), LINE_AS_OF)
    expect(renderToStaticMarkup(<FixedCostFromNote line={plain} />)).toBe("")
  })
})
