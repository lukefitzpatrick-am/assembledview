import assert from "node:assert/strict"
import { describe, it } from "vitest"
import React, { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { groupPacingRowsByPlacement } from "../channels/directDigitalAdapterShared"
import { AdGroupBreakdownTable } from "../shared/AdGroupBreakdownTable"
import { EntityBreakdownTable } from "../shared/EntityBreakdownTable"

// tsx compiles imported .tsx with classic JSX (tsconfig jsx: preserve).
;(globalThis as unknown as { React: typeof React }).React = React

describe("groupPacingRowsByPlacement", () => {
  it("a line item with 3 placements produces 3 rows, summed per placement", () => {
    const rows = groupPacingRowsByPlacement([
      {
        entityId: "plc-a",
        entityName: "Homepage MPU",
        impressions: 100,
        clicks: 10,
        results: 2,
        video3sViews: 8,
      },
      {
        entityId: "PLC-A",
        entityName: "",
        impressions: 50,
        clicks: 5,
        results: 1,
        video3sViews: 4,
      },
      {
        entityId: "plc-b",
        entityName: "Ros banner",
        impressions: 20,
        clicks: 2,
        results: 0,
        video3sViews: 1,
      },
      {
        entityId: "plc-c",
        entityName: "Preroll",
        impressions: 7,
        clicks: 1,
        results: 3,
        video3sViews: 6,
      },
      {
        entityId: "  ",
        entityName: "unknown should drop",
        impressions: 999,
        clicks: 999,
        results: 999,
        video3sViews: 999,
      },
      {
        entityId: null,
        entityName: "also drop",
        impressions: 1,
        clicks: 1,
        results: 1,
        video3sViews: 1,
      },
    ])

    assert.equal(rows.length, 3)
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    assert.equal(byId["plc-a"]?.name, "Homepage MPU")
    assert.equal(byId["plc-a"]?.impressions, 150)
    assert.equal(byId["plc-a"]?.clicks, 15)
    assert.equal(byId["plc-a"]?.videoCompletes, 12)
    assert.equal(byId["plc-b"]?.name, "Ros banner")
    assert.equal(byId["plc-b"]?.impressions, 20)
    assert.equal(byId["plc-c"]?.name, "Preroll")
    assert.equal(byId["plc-c"]?.impressions, 7)
    assert.equal(
      rows.some((r) => /unknown|also drop/i.test(r.name)),
      false,
    )
  })

  it("rows with clicks produce placement clicks and non-zero CTR", () => {
    const grouped = groupPacingRowsByPlacement([
      {
        entityId: "plc-mpu",
        entityName: "Homepage MPU",
        impressions: 400_000,
        clicks: 100,
      },
      {
        entityId: "plc-ros",
        entityName: "ROS banner",
        impressions: 463_761,
        clicks: 56,
      },
    ])
    const clickTotal = grouped.reduce((sum, row) => sum + Number(row.clicks ?? 0), 0)
    assert.equal(clickTotal, 156)

    const html = renderToStaticMarkup(
      createElement(EntityBreakdownTable, {
        rows: grouped,
        knownPlanLineIds: ["sinch001pd1"],
        entityNoun: { singular: "placement", plural: "placements" },
        columns: "delivery",
        defaultOpen: true,
      }),
    )
    const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1])
    // Placement · Impressions · Clicks · CTR · Video completions · Completion rate (impressions desc)
    assert.equal(cells[2], "56")
    assert.equal(cells[8], "100")
    assert.match(cells[3] ?? "", /\d\.\d{2}%/)
    assert.match(cells[9] ?? "", /\d\.\d{2}%/)
    assert.notEqual(cells[3], "0.00%")
    assert.notEqual(cells[9], "0.00%")
  })
})

describe("EntityBreakdownTable columns", () => {
  it("the delivery column set renders NO spend and NO CPC cell", () => {
    const html = renderToStaticMarkup(
      createElement(EntityBreakdownTable, {
        rows: [
          {
            name: "Homepage MPU",
            impressions: 150,
            clicks: 15,
            videoCompletes: 12,
          },
        ],
        knownPlanLineIds: ["mba001dd1"],
        entityNoun: { singular: "placement", plural: "placements" },
        columns: "delivery",
        defaultOpen: true,
      }),
    )

    assert.match(html, />Placement</)
    assert.match(html, />Impressions</)
    assert.match(html, />Clicks</)
    assert.match(html, />CTR</)
    assert.match(html, />Video completions</)
    assert.match(html, />Completion rate</)
    assert.match(html, /8\.00%/)
    assert.match(
      html,
      /Impressions, clicks, CTR, video completions and completion rate only/,
    )
    assert.equal(html.includes(">Spend<"), false)
    assert.equal(html.includes(">CPC<"), false)
    assert.equal(html.includes("$"), false)
    assert.match(html, /Show 1 placements|Hide 1 placements/)
  })

  it("delivery variant renders — when impressions is 0", () => {
    const html = renderToStaticMarkup(
      createElement(EntityBreakdownTable, {
        rows: [
          {
            name: "Zero impressions placement",
            impressions: 0,
            clicks: 4,
            videoCompletes: 9,
          },
        ],
        knownPlanLineIds: ["mba001dd1"],
        entityNoun: { singular: "placement", plural: "placements" },
        columns: "delivery",
        defaultOpen: true,
      }),
    )

    assert.match(html, />Completion rate</)
    const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1])
    // Placement · Impressions · Clicks · CTR · Video completions · Completion rate
    assert.equal(cells[3], "—")
    assert.equal(cells[5], "—")
  })

  it("spend variant renders its eight columns in order", () => {
    const html = renderToStaticMarkup(
      createElement(EntityBreakdownTable, {
        rows: [{ name: "Brand - exact", spend: 12.5, clicks: 4, impressions: 200 }],
        knownPlanLineIds: ["mba001se1"],
        entityNoun: { singular: "ad group", plural: "ad groups" },
        columns: "spend",
        defaultOpen: true,
      }),
    )

    const headerBlock = html.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? ""
    const headers = [...headerBlock.matchAll(/>([^<]+)<\/th>/g)].map((m) => m[1])
    assert.deepEqual(headers, [
      "Ad group",
      "Spend",
      "Clicks",
      "Impressions",
      "CPC",
      "CTR",
      "Conversions",
      "CPA",
    ])
    assert.equal(html.includes(">Video completions<"), false)
    assert.equal(html.includes(">Completion rate<"), false)
  })

  it("search renders its columns with conversions (regression)", () => {
    const html = renderToStaticMarkup(
      createElement(AdGroupBreakdownTable, {
        rows: [
          { name: "Brand - exact", spend: 12.5, clicks: 4, impressions: 200 },
          { name: "Generic - phrase", spend: 3, clicks: 1, impressions: 80 },
        ],
        knownPlanLineIds: ["mba001se1"],
        defaultOpen: true,
      }),
    )

    assert.match(html, />Ad group</)
    assert.match(html, />Spend</)
    assert.match(html, />Clicks</)
    assert.match(html, />Impressions</)
    assert.match(html, />CPC</)
    assert.match(html, />CTR</)
    assert.match(html, /Hide 2 ad groups/)
    assert.match(html, />Conversions</)
    assert.match(
      html,
      /Ad group delivery actuals for this line item\. Spend, clicks, impressions, CPC, CTR, conversions and cost per conversion only/,
    )
    assert.equal(html.includes(">Video completions<"), false)
    assert.equal(html.includes(">Completion rate<"), false)
    assert.equal(html.includes(">Placement<"), false)
  })
  it("names the campaign only when a line's ad groups span two campaigns", () => {
    const render = (rows: { name: string; campaign?: string; spend: number }[]) =>
      renderToStaticMarkup(
        createElement(AdGroupBreakdownTable, { rows, knownPlanLineIds: [], defaultOpen: true }),
      )
    const two = render([
      { name: "Maps", campaign: "Brand", spend: 5 },
      { name: "Maps", campaign: "Generic", spend: 4 },
    ])
    assert.match(two, />Brand</)
    assert.match(two, />Generic</)
    const one = render([
      { name: "Maps", campaign: "Brand", spend: 5 },
      { name: "Guides", campaign: "brand", spend: 4 },
    ])
    assert.equal(one.includes(">Brand<"), false)
  })
})
