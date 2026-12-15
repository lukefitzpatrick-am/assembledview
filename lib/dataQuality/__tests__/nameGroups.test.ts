import assert from "node:assert/strict"
import { test } from "node:test"

import { NO_CLIENT, groupNames } from "../nameGroups"

const row = (id: string, mba: string | null, account: string | null, spend: number | null, impressions: number) =>
  ({
    channel: "Search", platformEntityId: id, name: id, campaignName: "", account, firstDate: "2026-12-01", lastDate: "2026-12-14",
    spend, impressions, suggestion: { kind: "none", mba, lineItemId: null, action: "" },
  }) as never

test("groups by client name, then letter stem (unnamed plans of one client together), then account, with no client last and totals per group", () => {
  const groups = groupNames(
    [row("a", "they001", null, 10, 100), row("b", "They002", null, null, 50), row("c", "PENF", null, 1, 1), row("f", "penf002", null, 1, 1), row("d", null, "123-456", 2, 2), row("e", null, null, 3, 3)],
    { they001: "The Y", they002: "The Y" },
  )
  assert.deepEqual(groups.map((g) => [g.label, g.names.length, g.impressions, g.spend]), [
    ["Account 123-456", 1, 2, 2],
    ["PENF", 2, 2, 2],
    ["The Y", 2, 150, 10],
    [NO_CLIENT, 1, 3, 3],
  ])
})

test("a search account group shows the account's name when the warehouse has it (Luke 15 Dec), else its id", () => {
  const groups = groupNames([row("a", null, "2503623959", 1, 1), row("b", null, "3390941707", 1, 1)], {}, { "2503623959": "Boss AU" })
  assert.deepEqual(groups.map((g) => g.label), ["Account 3390941707", "Boss AU"])
})
