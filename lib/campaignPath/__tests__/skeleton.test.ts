import assert from "node:assert/strict"
import test from "node:test"

import { parseSkeleton, PLAN_SOURCE, skeletonFileName, skeletonSlides } from "../skeleton"

const sources = new Map([
  ["Krusty Brief.pdf", "Launch the new patty. Measure store visits."],
  ["BBO Schedule.xlsx", "Rate $12 CPM, 12 panels, total 1,250.00"],
  [PLAN_SOURCE, "Budget $90,000"],
])

test("every section in CAM-08 order; a missing section asks to be written", () => {
  const s = parseSkeleton({ sections: [{ key: "measurement", points: [{ text: "Store visits", source: "Krusty Brief.pdf" }], to_fill: [] }], partners: [] }, sources)
  assert.deepEqual(s.sections.map((x) => x.key), ["ask", "learned", "recommendation", "implementation", "measurement", "next_steps"])
  assert.deepEqual(s.sections[0].toFill, ["Nothing found. Write this section."])
  assert.equal(s.sections[4].points[0].source, "Krusty Brief.pdf")
})

test("a figure without a known file becomes a To fill check; plain words keep no source", () => {
  const s = parseSkeleton(
    { sections: [{ key: "ask", points: [{ text: "Budget $250,000", source: "made-up.xlsx" }, { text: "Launch the new patty" }, { text: "Rate $12 CPM", source: "bbo schedule.XLSX" }], to_fill: [] }], partners: [] },
    sources,
  )
  assert.deepEqual(s.sections[0].points, [{ text: "Launch the new patty", source: null }, { text: "Rate $12 CPM", source: "BBO Schedule.xlsx" }])
  assert.deepEqual(s.sections[0].toFill, ["Check: Budget $250,000 (no file found for this figure)"])
})

test("a figure whose number is not in the cited file becomes a check", () => {
  const s = parseSkeleton(
    { sections: [{ key: "ask", points: [{ text: "Rate $15 CPM", source: "BBO Schedule.xlsx" }, { text: "Total $1250", source: "BBO Schedule.xlsx" }], to_fill: [] }], partners: [] },
    sources,
  )
  assert.deepEqual(s.sections[0].points, [{ text: "Total $1250", source: "BBO Schedule.xlsx" }])
  assert.deepEqual(s.sections[0].toFill, ["Check: Rate $15 CPM (not found in BBO Schedule.xlsx)"])
})

test("partners need a real file; long text is cut; em dashes go", () => {
  const s = parseSkeleton(
    {
      sections: [],
      partners: [
        { partner: "Bikini Bottom Outdoor", source: "BBO Schedule.xlsx", points: [{ text: `12 panels — ${"x".repeat(400)}`, source: "BBO Schedule.xlsx" }], to_fill: ["Production cost"] },
        { partner: "Ghost Radio", source: "nowhere.pdf", points: [], to_fill: [] },
      ],
    },
    sources,
  )
  assert.equal(s.partners.length, 1)
  assert.equal(s.partners[0].points[0].text.length, 300)
  assert.ok(!s.partners[0].points[0].text.includes("—"))
})

test("slides: statement, then breaker and content per section, partners after Implementation, then what AVA read", () => {
  const s = parseSkeleton({ sections: [], partners: [{ partner: "BBO", source: "BBO Schedule.xlsx", points: [], to_fill: ["Rates"] }] }, sources)
  const slides = skeletonSlides(s, { clientName: "Krusty Krab", campaignName: "Patty Launch", mba: "krusty012", today: "2027-01-10", read: ["BBO Schedule.xlsx"], notRead: ["Scan.pdf"] })
  const titles = slides.map((x) => (x.kind === "statement" ? "S" : x.kind === "breaker" ? `B${x.number}` : x.title))
  assert.deepEqual(titles.slice(0, 3), ["S", "B01", "The ask"])
  assert.equal(titles[titles.indexOf("Implementation") + 1], "BBO")
  assert.equal(titles.at(-1), "What AVA read")
  const last = slides.at(-1)
  assert.ok(last?.kind === "content" && last.lines.some((l) => l.toFill && l.text === "Not read: Scan.pdf"))
  assert.equal(skeletonFileName("krusty012", "2027-01-10"), "krusty012 - Response skeleton - 2027-01-10.pptx")
})
