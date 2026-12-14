import { beforeEach, describe, expect, it, vi } from "vitest"

const readPlanVersionsForMbas = vi.fn()
let failRead = false
vi.mock("@/lib/data/readMediaPlans", () => ({
  readPlanVersionsForMbas: async (mbas: string[]) => {
    if (failRead) throw new Error("timeout")
    return readPlanVersionsForMbas(mbas)
  },
}))
vi.mock("@/lib/api/mediaPlanVersionsCache", () => ({
  getCachedMediaPlanVersions: async () => ({
    stale: false,
    fetchedAt: 1,
    data: [
      { id: 1, mba_number: "krusty001", version_number: 4 }, // staged ahead of published v3
      { id: 2, mba_number: "krusty002", version_number: 2 }, // the published one
      { id: 3, mba_number: "krusty003", version_number: 5 }, // staged, published row missing
    ],
    masters: [
      { mba_number: "krusty001", version_number: 3, mp_client_name: "Krusty Krab" },
      { mba_number: "krusty002", version_number: 2, mp_client_name: "Krusty Krab" },
      { mba_number: "krusty003", version_number: 4, mp_client_name: "Krusty Krab" },
    ],
  }),
}))

describe("Campaigns list: staged plans", () => {
  beforeEach(() => readPlanVersionsForMbas.mockReset())

  it("reads every staged plan's published row in one read, not one per plan", async () => {
    readPlanVersionsForMbas.mockResolvedValue([
      { id: 10, mba_number: "krusty001", version_number: 3, campaign_name: "Krabby Patty Summer", deliverySchedule: [1] },
      { id: 11, mba_number: "krusty001", version_number: 2, campaign_name: "Older" },
    ])
    const { fetchMediaPlansListFallback } = await import("@/lib/api/mediaPlansListCache")
    const rows = await fetchMediaPlansListFallback()

    expect(readPlanVersionsForMbas).toHaveBeenCalledTimes(1)
    expect([...readPlanVersionsForMbas.mock.calls[0][0]].sort()).toEqual(["krusty001", "krusty003"])
    const byMba = new Map(rows.map((r) => [r.mba_number, r]))
    expect(byMba.get("krusty001")).toMatchObject({ id: 10, version_number: 3, campaign_name: "Krabby Patty Summer" })
    expect(byMba.get("krusty001")).not.toHaveProperty("deliverySchedule")
    expect(byMba.get("krusty002")).toMatchObject({ id: 2, version_number: 2 })
    expect(byMba.has("krusty003")).toBe(false)
  })

  it("leaves staged plans out when the read fails, and keeps the rest", async () => {
    failRead = true
    const { fetchMediaPlansListFallback } = await import("@/lib/api/mediaPlansListCache")
    const rows = await fetchMediaPlansListFallback()
    expect(rows.map((r) => r.mba_number)).toEqual(["krusty002"])
  })
})
