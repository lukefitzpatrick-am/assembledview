import assert from "node:assert/strict"
import { test } from "node:test"

import { pageStarterChips } from "../pageStarterChips.js"

test("pageStarterChips: helper pages get helper prompts, others keep the mode chips", () => {
  assert.match(pageStarterChips("/pacing/overview")?.[0] ?? "", /pacing/)
  assert.match(pageStarterChips("/data-quality")?.[0] ?? "", /data quality/)
  assert.equal(pageStarterChips("/pacingx"), null)
  assert.match(pageStarterChips("/finance/invoicing")?.[0] ?? "", /month end/)
  assert.equal(pageStarterChips("/clients"), null)
  assert.equal(pageStarterChips(undefined), null)
})
