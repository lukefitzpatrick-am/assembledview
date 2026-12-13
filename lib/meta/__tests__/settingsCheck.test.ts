import assert from "node:assert/strict"
import { test } from "node:test"

import { checkMetaSettings, nameIsForPlan, type MetaAd, type MetaAdSet } from "../settingsCheck"

const account = { id: "act_1", name: "Krusty AU", currency: "AUD" }
const goodAdSet: MetaAdSet = {
  id: "s1",
  name: "fbig-krusty-au-prospecting-krusty012sm1",
  campaign_id: "c1",
  attribution_spec: [{ event_type: "CLICK_THROUGH", window_days: 7 }, { event_type: "VIEW_THROUGH", window_days: 1 }],
  targeting: { publisher_platforms: ["facebook", "instagram"], targeting_automation: { advantage_audience: 0 } },
}
const goodAd: MetaAd = {
  id: "a1",
  name: "image-hero-091226",
  adset_id: "s1",
  creative: {
    url_tags: "utm_source=facebook",
    object_story_spec: { link_data: { link: "https://krusty.example/" } },
    degrees_of_freedom_spec: { creative_features_spec: { text_optimizations: { enroll_status: "OPT_OUT" } } },
  },
}
const run = (over: { adSets?: MetaAdSet[]; ads?: MetaAd[]; currency?: string } = {}) =>
  checkMetaSettings({
    mbaNumber: "krusty012",
    account: { ...account, currency: over.currency ?? "AUD" },
    campaigns: [{ id: "c1", name: "fbig-krusty_krab-patty_launch-krusty012" }],
    adSets: over.adSets ?? [goodAdSet],
    ads: over.ads ?? [goodAd],
  })

test("a plan set up to Assembled defaults has no findings", () => {
  const r = run()
  assert.deepEqual(r.findings, [])
  assert.deepEqual(r.counts, { campaigns: 1, adSets: 1, ads: 1 })
})

test("names carry the plan by MBA or line id, not by a longer MBA", () => {
  assert.equal(nameIsForPlan("x-KRUSTY012sm1", "krusty012"), true)
  assert.equal(nameIsForPlan("krusty012 always on", "krusty012"), true)
  assert.equal(nameIsForPlan("bkrusty012sm1", "krusty012"), false)
  assert.equal(nameIsForPlan("krusty013sm1", "krusty012"), false)
})

test("other plans, archived items and ad sets outside the plan are left out", () => {
  const r = run({
    adSets: [
      goodAdSet,
      { ...goodAdSet, id: "s2", name: "other-golf001sm1", campaign_id: "c9" },
      { ...goodAdSet, id: "s3", effective_status: "ARCHIVED" },
    ],
    ads: [goodAd, { ...goodAd, id: "a2", adset_id: "s2", name: "x" }],
  })
  assert.deepEqual(r.counts, { campaigns: 1, adSets: 1, ads: 1 })
})

test("flags each setting that differs from Assembled defaults", () => {
  const r = run({
    currency: "EUR",
    adSets: [
      goodAdSet,
      {
        id: "s2",
        name: "fbig-krusty-au-retargeting-krusty012",
        campaign_id: "c1",
        attribution_spec: [{ event_type: "CLICK_THROUGH", window_days: 1 }],
        targeting: {
          publisher_platforms: ["facebook", "audience_network", "threads"],
          geo_locations: { location_types: ["home", "travel_in"] },
          targeting_automation: { advantage_audience: 1 },
        },
      },
      { id: "s3", name: "krusty012sm3", campaign_id: "c1", attribution_spec: goodAdSet.attribution_spec, targeting: {} },
    ],
    ads: [
      {
        id: "a2",
        name: "video",
        adset_id: "s2",
        creative: {
          asset_feed_spec: { link_urls: [{ website_url: "https://krusty.example/menu" }] },
          degrees_of_freedom_spec: {
            creative_features_spec: {
              image_touchups: { enroll_status: "OPT_IN" },
              text_optimizations: { enroll_status: "OPT_OUT" },
              product_extensions: { enroll_status: "OPT_IN" },
            },
          },
        },
      },
    ],
  })
  const kinds = r.findings.map((f) => `${f.kind}:${f.id}`).sort()
  assert.deepEqual(kinds, [
    "advantage_audience:s2",
    "attribution_mixed:act_1",
    "currency:act_1",
    "enhancements_on:a2",
    "location_travel:s2",
    "no_line_id:s2",
    "no_utm:a2",
    "placements:s2",
    "placements:s3",
  ])
  assert.match(r.findings.find((f) => f.kind === "enhancements_on")!.detail, /image touchups, product extensions/)
  assert.match(r.findings.find((f) => f.id === "s2" && f.kind === "placements")!.detail, /audience_network, threads/)
  assert.match(r.findings.find((f) => f.id === "s3")!.detail, /Advantage\+ placements/)
})

test("a UTM in the link itself counts as tagged", () => {
  const ad = { ...goodAd, creative: { object_story_spec: { link_data: { link: "https://k.example/?utm_source=fb" } } } }
  assert.deepEqual(run({ ads: [ad] }).findings, [])
})
