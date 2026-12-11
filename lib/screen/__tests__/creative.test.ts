import { describe, expect, it } from "vitest"

import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { pickCreative } from "@/lib/screen/creative"
import { findMoney } from "@/lib/screen/types"

const live = new Map([
  ["mba1", { client: "Jayco", campaign: "Summer" }],
  ["mba2", { client: "Golf Australia", campaign: "Open" }],
  ["mba3", { client: "Jayco", campaign: "Winter" }],
])

describe("pickCreative", () => {
  it("takes each live client's most-seen ad with a preview, most impressions first", () => {
    const out = pickCreative({
      live,
      withPreview: new Set(["meta|a", "meta|b", "tiktok|c", "meta|nolive"]),
      delivery: [
        { platform: "meta", creativeKey: "a", mbaNumber: "MBA1", impressions: 500 },
        { platform: "meta", creativeKey: "b", mbaNumber: "mba3", impressions: 900 },
        { platform: "tiktok", creativeKey: "c", mbaNumber: "mba2", impressions: 700 },
        { platform: "meta", creativeKey: "nopreview", mbaNumber: "mba2", impressions: 99999 },
        { platform: "meta", creativeKey: "nolive", mbaNumber: "ended", impressions: 99999 },
        { platform: "cm360", creativeKey: "a", mbaNumber: "mba1", impressions: 99999 },
      ],
    })
    expect(out).toEqual([
      { client: "Jayco", campaign: "Winter", platform: "meta", creativeKey: "b", impressions: 900 },
      { client: "Golf Australia", campaign: "Open", platform: "tiktok", creativeKey: "c", impressions: 700 },
    ])
  })

  it("adds up an ad across plans and files it under the plan it delivered most on", () => {
    const out = pickCreative({
      live,
      withPreview: new Set(["meta|a"]),
      delivery: [
        { platform: "meta", creativeKey: "a", mbaNumber: "mba1", impressions: 100 },
        { platform: "meta", creativeKey: "a", mbaNumber: "mba2", impressions: 300 },
      ],
    })
    expect(out).toEqual([{ client: "Golf Australia", campaign: "Open", platform: "meta", creativeKey: "a", impressions: 400 }])
  })

  it("shows at most four", () => {
    const many = new Map(Array.from({ length: 6 }, (_, i) => [`m${i}`, { client: `C${i}`, campaign: "x" }] as const))
    const out = pickCreative({
      live: many,
      withPreview: new Set(Array.from({ length: 6 }, (_, i) => `meta|k${i}`)),
      delivery: Array.from({ length: 6 }, (_, i) => ({ platform: "meta", creativeKey: `k${i}`, mbaNumber: `m${i}`, impressions: i + 1 })),
    })
    expect(out.map((c) => c.client)).toEqual(["C5", "C4", "C3", "C2"])
  })

  it("rides in the snapshot with no money", () => {
    const snap = buildScreenSnapshot({
      today: "2026-12-11",
      builtAt: "2026-12-11T00:00:00Z",
      campaigns: [],
      livePublishers: [],
      pacing: null,
      creative: { asOfDate: "2026-12-10", items: [{ client: "Jayco", campaign: "Summer", platform: "meta", creativeKey: "a", impressions: 10 }] },
    })
    expect(snap.creative?.items).toHaveLength(1)
    expect(findMoney(snap)).toEqual([])
  })
})
