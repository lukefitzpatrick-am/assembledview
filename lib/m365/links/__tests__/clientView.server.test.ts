/** Admin > Microsoft 365, one client (Q590-Q594): every AV campaign of the client with what the zz Previous Campaigns rule does with it. */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const selects: unknown[][] = []
function chain(): unknown {
  const c: unknown = new Proxy(function () {}, {
    get(_t, p) {
      if (p === "then") return (resolve: (v: unknown) => void) => resolve(selects.shift() ?? [])
      return () => c
    },
  })
  return c
}
vi.mock("@/db", () => ({ getDb: () => ({ select: () => chain() }) }))
const plan = { due: [] as unknown[], held: [] as unknown[], on: [{ code: "boss", by: "luke", at: "x" }] as unknown[] | null }
vi.mock("@/lib/m365/links/previousCampaigns.server", () => ({
  rolloutClients: async () => plan.on,
  dueToMove: async () => ({ due: plan.due, held: plan.held }),
}))
vi.mock("@/lib/m365/links/create.server", () => ({ missingWriteEnv: () => [], provisioningClients: () => ({}) }))

const { clientView } = await import("../clientView.server")

const link = (mba: string) => ({ recordType: "campaign", recordKey: mba, status: "ready", lastError: null, webUrl: `https://x/${mba}`, channelWebUrl: "https://t" })
const master = (mba: string, status = "booked") => ({ mba, name: `Campaign ${mba}`, status, publishedEnd: "2027-06-30" })

beforeEach(() => {
  selects.length = 0
  plan.due = []
  plan.held = []
  plan.on = [{ code: "boss", by: "luke", at: "x" }]
})

describe("clientView", () => {
  it("says for each campaign whether it moves, was moved, was moved back, is not linked or stays, moves first", async () => {
    selects.push(
      [{ recordType: "client", recordKey: "boss", name: "Boss Engineering", webUrl: "https://site", teamId: "t" }, link("BOSS009"), link("BOSS008"), link("BOSS007"), link("BOSS010")],
      [master("BOSS005", "completed"), master("BOSS007", "cancelled"), master("BOSS008", "cancelled"), master("BOSS009", "cancelled"), master("BOSS010")],
      [{ mbaNumber: "BOSS008", fy: "FY27", movedAt: "2026-12-15T05:00:00Z" }],
    )
    plan.due = [{ mba: "BOSS009", reason: "cancelled", fy: "FY27" }]
    plan.held = [{ mba: "BOSS007", why: "Moved back by luke" }]
    const out = await clientView("BOSS")
    expect(out.ruleOn).toBe(true)
    expect(out.link?.name).toBe("Boss Engineering")
    expect(out.campaigns.map((c) => [c.mba, c.rule])).toEqual([
      ["BOSS009", "moves"],
      ["BOSS008", "moved"],
      ["BOSS007", "held"],
      ["BOSS005", "not_linked"],
      ["BOSS010", "stays"],
    ])
    expect(out.campaigns[0].ruleText).toBe("Cancelled: moves to FY27")
    expect(out.campaigns[1].ruleText).toBe("Moved to zz Previous Campaigns / FY27 on 2026-12-15")
  })

  it("says 'would move' when the rule is off for the client", async () => {
    plan.on = []
    selects.push([link("BOSS009")], [master("BOSS009", "cancelled")], [])
    plan.due = [{ mba: "BOSS009", reason: "cancelled", fy: "FY27" }]
    const out = await clientView("boss")
    expect(out.ruleOn).toBe(false)
    expect(out.campaigns[0].ruleText).toBe("Cancelled: would move (rule off for this client) to FY27")
  })
})
