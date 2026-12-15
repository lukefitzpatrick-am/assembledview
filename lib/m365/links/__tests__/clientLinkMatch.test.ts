import assert from "node:assert/strict"
import test from "node:test"

import { teamMatchesClient } from "../clientMatch"

test("a Team matches its client by the code at the end, or by the client's name", () => {
  assert.equal(teamMatchesClient("Krusty Krab-krusty", "krusty", "Krusty Krab"), true)
  assert.equal(teamMatchesClient("Krusty Krab - KRUSTY", "krusty", "Something else"), true)
  assert.equal(teamMatchesClient("Humanforce", "humfor", "Humanforce"), true)
  assert.equal(teamMatchesClient("Humanforce Marketing", "humfor", "Humanforce"), true)
  assert.equal(teamMatchesClient("Chum Bucket-chum", "krusty", "Krusty Krab"), false)
  assert.equal(teamMatchesClient("AB", "zz", "AB"), false, "very short names never match on name alone")
})
