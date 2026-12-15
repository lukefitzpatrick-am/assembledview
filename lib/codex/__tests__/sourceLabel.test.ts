import assert from "node:assert/strict"
import test from "node:test"

import { taskSourceHint, taskSourceLabel } from "../sourceLabel"

test("meeting tasks read as plain words", () => {
  assert.equal(taskSourceLabel("ava", true), "Added from a meeting")
  assert.equal(taskSourceLabel("ava", false), "From a meeting")
  assert.equal(taskSourceLabel("profile:12"), "From a client profile")
  assert.match(taskSourceHint("ava", true), /Dismiss/)
})
