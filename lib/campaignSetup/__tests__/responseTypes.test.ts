import assert from "node:assert/strict"
import test from "node:test"

import { CAMPAIGN_PROFILE, expandSeedDueDates } from "@/lib/codex/seedProfile"
import { profileForResponseType } from "../responseTypes"

const labels = (t: "simple" | "standard" | "full") => profileForResponseType(t).tasks.map((r) => r.label)

test("full is the whole Campaign profile; the others leave rows out and keep the profile name", () => {
  assert.deepEqual(labels("full"), CAMPAIGN_PROFILE.tasks.map((r) => r.label))
  assert.ok(!labels("standard").includes("Client plan presentation"))
  assert.equal(labels("standard").length, CAMPAIGN_PROFILE.tasks.length - 1)
  for (const gone of ["Issue media briefs", "Collate publisher responses", "Client plan presentation", "PCA"]) assert.ok(!labels("simple").includes(gone))
  assert.ok(labels("simple").includes("Go-live check"))
  for (const t of ["simple", "standard", "full"] as const) assert.equal(profileForResponseType(t).name, CAMPAIGN_PROFILE.name)
})

test("with no response date the early tasks are dated from the start", () => {
  const rows = expandSeedDueDates({ profile: profileForResponseType("simple"), campaignStart: "2027-02-01", campaignEnd: "2027-02-28" })
  assert.equal(rows.find((r) => r.label === "Confirm brief and objectives")?.dueYmd, "2027-01-11")
})
