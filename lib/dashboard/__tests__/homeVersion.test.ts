import assert from "node:assert/strict"
import test from "node:test"

import { homeVersionFrom } from "../homeVersion.js"

test("homeVersionFrom takes new or classic from a link or storage, nothing else", () => {
  assert.equal(homeVersionFrom("new"), "new")
  assert.equal(homeVersionFrom(["classic", "new"]), "classic")
  for (const v of [null, undefined, "", "Classic", "old"]) assert.equal(homeVersionFrom(v), null)
})
