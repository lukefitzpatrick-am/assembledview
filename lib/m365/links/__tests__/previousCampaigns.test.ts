import assert from "node:assert/strict"
import test from "node:test"

import { archivedDescription, australianFy, channelsForMba, moveReason, restoredDescription, sameName, sixMonthsBefore } from "../previousCampaigns"

test("the financial year of a start date runs 1 July to 30 June (Q493)", () => {
  assert.equal(australianFy("2025-08-14"), "FY26")
  assert.equal(australianFy("2026-06-30"), "FY26")
  assert.equal(australianFy("2026-07-01"), "FY27")
  assert.equal(australianFy("2000-01-01"), "FY00")
  assert.equal(australianFy("2099-12-31"), "FY00")
  assert.equal(australianFy(null), null)
  assert.equal(australianFy("14/08/2025"), null)
})

test("six months before clamps to the end of a short month", () => {
  assert.equal(sixMonthsBefore("2026-12-15"), "2026-06-15")
  assert.equal(sixMonthsBefore("2026-03-10"), "2025-09-10")
  assert.equal(sixMonthsBefore("2026-08-31"), "2026-02-28")
  assert.equal(sixMonthsBefore("2028-08-31"), "2028-02-29")
  assert.throws(() => sixMonthsBefore("nope"))
})

test("cancelled moves at once; ended needs a published end more than 6 months ago (Q492)", () => {
  const today = "2026-12-15"
  assert.equal(moveReason({ status: "Cancelled", publishedEnd: null }, today), "cancelled")
  assert.equal(moveReason({ status: "cancelled", publishedEnd: "2027-03-01" }, today), "cancelled")
  assert.equal(moveReason({ status: "booked", publishedEnd: "2026-06-14" }, today), "ended")
  assert.equal(moveReason({ status: "booked", publishedEnd: "2026-06-15" }, today), null, "exactly 6 months is not more than 6 months")
  assert.equal(moveReason({ status: "completed", publishedEnd: null }, today), null, "no published plan: only moves when cancelled")
  assert.equal(moveReason({ status: null, publishedEnd: "bad" }, today), null)
})

test("channels for an MBA ignore case, tabs and extra spaces", () => {
  const channels = [
    { displayName: "BOSS FY27 Agriculture Annual Campaign - BOSS009" },
    { displayName: "BOSS Engineering FY27 Automotive - \tBOSS011" },
    { displayName: "Jayco NZ - Winter Stock Clearance - jayco016" },
    { displayName: "Jayco NZ - Winter Stock Clearance - \tjayco016" },
    { displayName: "General" },
    { displayName: "Not boss0090 - BOSS0090" },
  ]
  assert.equal(channelsForMba(channels, "boss009").length, 1)
  assert.equal(channelsForMba(channels, "BOSS011").length, 1)
  assert.equal(channelsForMba(channels, "jayco016").length, 2, "two channels for one campaign is a skip")
  assert.equal(channelsForMba(channels, "general").length, 1)
  assert.equal(sameName("zz  Previous\tCampaigns", "ZZ Previous Campaigns"), true)
  assert.equal(sameName("zz Previous Campaign", "zz Previous Campaigns"), false)
})

test("an archived channel's description says where it went, and Move back takes that off again (Q511)", () => {
  const was = "BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009  |  status: cancelled"
  const now = archivedDescription(was, "FY27")
  assert.equal(now, `Archived to zz Previous Campaigns / FY27  |  ${was}`)
  assert.equal(archivedDescription(now, "FY27"), now)
  assert.equal(restoredDescription(now), was)
  assert.equal(archivedDescription("", "FY26"), "Archived to zz Previous Campaigns / FY26")
  assert.equal(restoredDescription("Archived to zz Previous Campaigns / FY26"), "")
  assert.equal(restoredDescription(was), was)
})

test("zz rename: due 3 months after the published end, never for cancelled; name keeps the MBA within 50 characters (Q911-913)", async () => {
  const { zzRenameDue, monthsBefore } = await import("../previousCampaigns")
  const { zzChannelName, isZzName, campaignChannelName } = await import("../write")
  assert.equal(monthsBefore("2026-12-15", 3), "2026-09-15")
  assert.equal(monthsBefore("2026-05-31", 3), "2026-02-28")
  assert.equal(zzRenameDue({ status: "booked", publishedEnd: "2026-09-14" }, "2026-12-15"), true)
  assert.equal(zzRenameDue({ status: "booked", publishedEnd: "2026-09-15" }, "2026-12-15"), false)
  assert.equal(zzRenameDue({ status: "cancelled", publishedEnd: "2026-01-01" }, "2026-12-15"), false)
  assert.equal(zzRenameDue({ status: "booked", publishedEnd: null }, "2026-12-15"), false)
  assert.equal(zzChannelName("Summer Sale", "BOSS009"), "zz - Summer Sale - BOSS009")
  const long = zzChannelName("BOSS FY27 Agriculture Annual Campaign", "BOSS009")
  assert.equal(long, "zz - BOSS FY27 Agriculture Annual Campai - BOSS009")
  assert.ok(long.length <= 50)
  assert.equal(campaignChannelName("Summer Sale", "BOSS009"), "Summer Sale - BOSS009")
  assert.equal(isZzName(long), true)
  assert.equal(isZzName("ZZ -  x"), true)
  assert.equal(isZzName("zz Previous Campaigns"), false)
  assert.deepEqual(channelsForMba([{ displayName: long }], "boss009").length, 1)
})
