import { describe, expect, it } from "vitest"

import { LINE_CHANNELS } from "@/db/schema/lineChannelValues"
import { buildScreenSnapshot, type ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import { SCREEN_CHANNEL_FAMILY } from "@/lib/screen/channelFamily"
import { assertNoMoney, findMoney } from "@/lib/screen/types"

const TODAY = "2026-12-10"

function row(over: Partial<ScreenCampaignRow>): ScreenCampaignRow {
  return {
    mbaNumber: "abc001",
    clientName: "Acme",
    campaignName: "Summer",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    channels: ["social"],
    ...over,
  }
}

function build(campaigns: ScreenCampaignRow[], livePublishers: (string | null)[] = []) {
  return buildScreenSnapshot({ today: TODAY, builtAt: "2026-12-09T22:00:00.000Z", campaigns, livePublishers, pacing: null })
}

describe("buildScreenSnapshot", () => {
  it("counts live campaigns on today's date, inclusive of both ends", () => {
    const s = build([
      row({ mbaNumber: "a1", startDate: TODAY, endDate: TODAY }),
      row({ mbaNumber: "a2", startDate: "2026-11-01", endDate: TODAY }),
      row({ mbaNumber: "a3", startDate: "2026-11-01", endDate: "2026-12-09" }),
      row({ mbaNumber: "a4", startDate: "2026-12-11", endDate: "2027-01-31" }),
    ])
    expect(s.live.campaigns).toBe(2)
  })

  it("counts upcoming from tomorrow to today + 30, soonest first, four shown", () => {
    const s = build([
      row({ mbaNumber: "u1", startDate: "2027-01-09", endDate: "2027-02-01", clientName: "Late" }),
      row({ mbaNumber: "u2", startDate: "2026-12-11", endDate: "2027-01-01", clientName: "Soon" }),
      row({ mbaNumber: "u3", startDate: "2027-01-10", endDate: "2027-02-01" }),
      row({ mbaNumber: "u4", startDate: "2026-12-20", endDate: "2027-02-01" }),
      row({ mbaNumber: "u5", startDate: "2026-12-21", endDate: "2027-02-01" }),
      row({ mbaNumber: "u6", startDate: "2026-12-22", endDate: "2027-02-01" }),
    ])
    expect(s.upcoming.campaigns).toBe(5)
    expect(s.upcoming.next).toHaveLength(4)
    expect(s.upcoming.next[0]).toMatchObject({ client: "Soon", startDate: "2026-12-11" })
  })

  it("lists clients by live campaigns, most first, merging case", () => {
    const s = build([
      row({ mbaNumber: "c1", clientName: "Zed" }),
      row({ mbaNumber: "c2", clientName: "acme" }),
      row({ mbaNumber: "c3", clientName: "Acme " }),
      row({ mbaNumber: "c4", clientName: null }),
    ])
    expect(s.live.clients).toBe(2)
    expect(s.live.clientNames).toEqual(["acme", "Zed"])
  })

  it("counts each campaign once per media family", () => {
    const s = build([
      row({ mbaNumber: "f1", channels: ["social", "influencers", "search"] }),
      row({ mbaNumber: "f2", channels: ["search", "television"] }),
    ])
    expect(s.live.byFamily).toEqual([
      { family: "search_display", label: "Search and display", campaigns: 2 },
      { family: "social", label: "Social and creators", campaigns: 1 },
      { family: "video", label: "Video and TV", campaigns: 1 },
    ])
  })

  it("dedupes publishers by case and sorts them", () => {
    const s = build([row({})], ["Nine", " nine ", "Meta", null, ""])
    expect(s.publishers).toEqual({ count: 2, names: ["Meta", "Nine"] })
  })

  it("drops a name that carries a dollar figure (D1)", () => {
    const s = build([row({ mbaNumber: "d1", startDate: "2026-12-12", campaignName: "Win $10,000 summer" })])
    expect(s.upcoming.next[0]!.campaign).toBe("Campaign")
    expect(findMoney(s)).toEqual([])
  })

  it("never carries a money key or value (D1)", () => {
    const s = build([row({})], ["Nine"])
    expect(() => assertNoMoney(s)).not.toThrow()
    expect(findMoney({ live: { budgetCents: 1 } })).toEqual(["$.live.budgetCents"])
    expect(findMoney({ a: ["spent $4.8M"] })).toEqual(["$.a[0]"])
    expect(() => assertNoMoney({ spend: 1 })).toThrow(/D1/)
  })
})

describe("SCREEN_CHANNEL_FAMILY", () => {
  it("maps every plan channel", () => {
    expect(Object.keys(SCREEN_CHANNEL_FAMILY).sort()).toEqual([...LINE_CHANNELS].sort())
  })
})
