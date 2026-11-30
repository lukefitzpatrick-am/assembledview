/** PIN2: Pinterest lines go live only on pinterest fact rows (SML001SM3). */
import assert from "node:assert/strict"
import test from "node:test"

import { partitionPinterestDeliveryLines } from "../partitionRedditDeliveryLines"

const line = { line_item_id: "SML001SM3", platform: "Pinterest" }

test("Pinterest line with pinterest rows is live; a reddit row does not count", () => {
  const live = partitionPinterestDeliveryLines([line], [{ channel: "pinterest", lineItemId: "sml001sm3" }])
  assert.equal(live.live.length, 1)
  assert.deepEqual(live.awaiting, [])
  const other = partitionPinterestDeliveryLines([line], [{ channel: "reddit", lineItemId: "sml001sm3" }])
  assert.deepEqual(other.live, [])
  assert.equal(other.awaiting.length, 1)
})
