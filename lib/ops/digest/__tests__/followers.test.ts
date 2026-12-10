import assert from "node:assert/strict"
import { test } from "node:test"

import type { DigestCampaignRow } from "../banding"
import type { PacingDigestPayload } from "../buildPacingDigest"
import { buildPacingDigestEmailHtml } from "../email"
import { followerDigests } from "../followers"

const row = (mbaNumber: string, band: DigestCampaignRow["band"]): DigestCampaignRow => ({
  clientName: "Krusty Krab",
  mbaNumber,
  campaignName: `Campaign ${mbaNumber}`,
  channel: "social",
  band,
  deliveredPct: 0.5,
  timeElapsedPct: 0.6,
  daysLeft: 10,
  lineItemCount: 2,
})

const rows = [row("KRUSTY012", "at-risk"), row("KRUSTY013", "on"), row("KRUSTY014", "ahead")]
const payload = {
  asOfDate: "2027-02-10",
  countToDate: "2027-02-09",
  builtAt: "2027-02-10T00:00:00Z",
  cacheNote: "test",
  rows,
  atRisk: [rows[0]],
  groups: { "at-risk": [rows[0]], behind: [], "no-data": [], on: [rows[1]], ahead: [rows[2]] },
  counts: { atRisk: 1, behind: 0, on: 1, ahead: 1, noData: 0, total: 3 },
  relabels: { day: "2027-02-09", events: [], drift: [] },
} as PacingDigestPayload

test("each follower gets only the campaigns they follow, any letter case; no ops sections", () => {
  const out = followerDigests(payload, [
    { email: "b@x.au", mbaNumber: "krusty013" },
    { email: "a@x.au", mbaNumber: "KRUSTY012" },
    { email: "a@x.au", mbaNumber: "KRUSTY014" },
    { email: "c@x.au", mbaNumber: "OTHER001" },
  ])
  assert.deepEqual(out.map((d) => d.email), ["a@x.au", "b@x.au"])
  const a = out[0].payload
  assert.deepEqual(a.rows.map((r) => r.mbaNumber), ["KRUSTY012", "KRUSTY014"])
  assert.deepEqual(a.counts, { atRisk: 1, behind: 0, on: 0, ahead: 1, noData: 0, total: 2 })
  assert.equal(a.relabels, undefined)
  const html = buildPacingDigestEmailHtml(a)
  assert.doesNotMatch(html, /Delivery relabels/)
  assert.doesNotMatch(html, /KRUSTY013/)
  // The ops email still has the relabels section.
  assert.match(buildPacingDigestEmailHtml(payload), /Delivery relabels/)
})
