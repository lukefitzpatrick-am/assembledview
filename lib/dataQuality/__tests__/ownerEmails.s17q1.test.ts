/**
 * S17 Q1 A: owners get one Monday email of their overdue Data quality items.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { buildOwnerOverdueEmails, runOwnerOverdueEmails, type OwnerEmail } from "../ownerEmails.server"
import type { DataQualityItem } from "../rules"

const item = (over: Partial<DataQualityItem>): DataQualityItem => ({
  id: 1,
  ruleKey: "publish.no_publisher",
  mbaNumber: "acme001",
  lineItemId: "acme001sp1",
  clientId: 1,
  clientName: "Acme",
  message: "Line has no publisher.",
  fixLabel: "Open the plan",
  fixHref: "/mediaplans/mba/acme001/edit",
  ownerEmail: "sam@x.com",
  ownerName: "Sam",
  firstSeenAt: "2026-11-20T00:00:00Z",
  lastSeenAt: "2026-11-30T00:00:00Z",
  ...over,
})

// Monday 30 Nov 2026, 07:15 Melbourne.
const MONDAY = new Date("2026-11-29T20:15:00Z")

describe("S17 Q1 owner overdue emails", () => {
  it("one email per owner, overdue only, unassigned left out, oldest first, links when a base URL is set", () => {
    const emails = buildOwnerOverdueEmails(
      [
        item({ id: 1, firstSeenAt: "2026-11-25T00:00:00Z" }),
        item({ id: 2, firstSeenAt: "2026-11-20T00:00:00Z", mbaNumber: "acme002" }),
        item({ id: 3, firstSeenAt: "2026-11-29T00:00:00Z" }), // 0 to 1 days: not overdue
        item({ id: 4, ownerEmail: null }),
        item({ id: 5, ownerEmail: "Kim@X.com" }),
      ],
      MONDAY,
      "https://av.example/",
    )
    assert.deepEqual(emails.map((e) => [e.to, e.count]), [["sam@x.com", 2], ["kim@x.com", 1]])
    const sam = emails[0]!
    assert.ok(sam.text.indexOf("acme002") < sam.text.indexOf("acme001"))
    assert.match(sam.html, /href="https:\/\/av\.example\/mediaplans\/mba\/acme001\/edit"/)
    assert.equal(buildOwnerOverdueEmails([item({})], MONDAY, "")[0]!.html.includes("href"), false)
  })

  it("escapes item text in the HTML", () => {
    const [email] = buildOwnerOverdueEmails([item({ message: "<b>x</b>" })], MONDAY, "")
    assert.ok(email!.html.includes("&lt;b&gt;x&lt;/b&gt;"))
  })

  it("runs only with both switches on, on a Melbourne Monday, once a week", async () => {
    const sent: OwnerEmail[] = []
    let claimed = false
    const io = {
      now: MONDAY,
      load: async () => [item({})],
      claimWeek: async () => (claimed ? false : (claimed = true)),
      send: async (e: OwnerEmail) => {
        sent.push(e)
      },
      baseUrl: "",
    }
    assert.deepEqual(await runOwnerOverdueEmails({ ...io, isOn: async (k) => k === "data_quality_plan_list" }), { skipped: "switch off" })
    assert.deepEqual(await runOwnerOverdueEmails({ ...io, isOn: async () => true, now: new Date("2026-11-30T20:15:00Z") }), { skipped: "not Monday" })
    assert.deepEqual(await runOwnerOverdueEmails({ ...io, isOn: async () => true }), { sent: 1, failed: 0 })
    assert.deepEqual(await runOwnerOverdueEmails({ ...io, isOn: async () => true }), { skipped: "already sent" })
    assert.equal(sent.length, 1)
  })
})
