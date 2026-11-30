import { describe, expect, it } from "vitest"

import { pickHighestPlannedBasisVersionPerMba } from "@/lib/dashboard/plannedSpendConsistency"

const row = (mba: string, version: number, status: string) => ({
  mp_mba_number: mba,
  mp_version: version,
  mp_campaignstatus: status,
})

// C-30: a newer Cancelled version hides older live rows; a newer draft or planned one does not.
describe("C-30 commercial version per MBA", () => {
  it("drops candel002 when its newest version is Cancelled", () => {
    const plans = [row("candel002", 1, "Booked"), row("candel002", 2, "Approved"), row("candel002", 3, "Cancelled")]
    expect(pickHighestPlannedBasisVersionPerMba(plans)).toEqual([])
  })

  it("reaches past a newer draft or planned version to the booked one", () => {
    const plans = [row("abc001", 1, "booked"), row("abc001", 2, "draft"), row("abc001", 3, "Planned")]
    expect(pickHighestPlannedBasisVersionPerMba(plans)).toEqual([row("abc001", 1, "booked")])
  })

  it("keeps a booked version that is newer than an old cancellation", () => {
    const plans = [row("abc002", 1, "cancelled"), row("abc002", 2, "Booked"), row("abc002", 3, "draft")]
    expect(pickHighestPlannedBasisVersionPerMba(plans)).toEqual([row("abc002", 2, "Booked")])
  })

  it("scopes the cancellation to its own MBA", () => {
    const plans = [row("candel002", 1, "Booked"), row("candel002", 2, "Cancelled"), row("cuheal001", 1, "Approved")]
    expect(pickHighestPlannedBasisVersionPerMba(plans)).toEqual([row("cuheal001", 1, "Approved")])
  })
})
