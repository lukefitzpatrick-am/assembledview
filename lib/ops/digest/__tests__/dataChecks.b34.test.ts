/**
 * The pacing digest's data sections (Tue and Fri 09:30 AEDT). The B34 Data
 * checks section (switch pacing_digest_data_checks) and the S5 Unmatched
 * delivery section (switch unmatched_delivery_queue) were retired (Q562): the
 * digest never reads or shows them. The S17 Data quality section stays.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../../test/mockModuleHarness.js"
import { DATA_CHECKS_DEADLINE_MS } from "../dataChecks.js"
import { buildPacingDigestEmailHtml } from "../email.js"
import type { PacingDigestPayload } from "../buildPacingDigest.js"

function payload(): PacingDigestPayload {
  return {
    asOfDate: "2026-11-13",
    countToDate: "2026-11-12",
    builtAt: "2026-11-12T20:00:00.000Z",
    cacheNote: "",
    rows: [],
    atRisk: [],
    groups: { "at-risk": [], behind: [], on: [], ahead: [], "no-data": [] },
    counts: { atRisk: 0, behind: 0, on: 0, ahead: 0, noData: 0, total: 0 },
    relabels: { day: "2026-11-12", events: [], drift: [] },
  }
}

test("the email has no Data checks or Unmatched delivery section; the one deadline is 45 seconds", () => {
  const html = buildPacingDigestEmailHtml(payload())
  assert.doesNotMatch(html, /Data checks/)
  assert.doesNotMatch(html, /Unmatched delivery/)
  assert.equal(DATA_CHECKS_DEADLINE_MS, 45_000)
})

// --- the builder ---------------------------------------------------------

let dataQualityImpl: () => Promise<unknown> = async () => null

if (supportsMockModule()) {
  await mock.module!("@/lib/pacing/campaigns/pacingRowsCache", {
    namedExports: {
      pacingScopeKey: () => "all",
      getCachedSearchPacingRows: async () => [],
      getCachedSocialPacingRows: async () => [],
      getCachedProgrammaticPacingRows: async () => [],
      getCachedAdServingPacingRows: async () => [],
      getCachedDirectPacingRows: async () => [],
    },
  })
  await mock.module!("@/lib/pacing/portfolio/portfolioSnapshotStore", {
    namedExports: { readPortfolioSnapshot: async () => null },
  })
  await mock.module!("@/lib/pacing/relabel/listRelabelDrift", {
    namedExports: { listRelabelDrift: async () => [] },
  })
  await mock.module!("@/lib/pacing/relabel/repo", {
    namedExports: { listRelabelLogForDay: async () => [] },
  })
  await mock.module!("@/lib/ops/digest/loadDataChecks", {
    namedExports: { loadDigestDataQuality: () => dataQualityImpl() },
  })
}

const skip = mockModuleSkip()
const NOW = new Date("2026-11-12T20:00:00Z")

test("S17 builder: the Data quality section is attached when on; off or a throw leaves the payload and email as before", { skip }, async () => {
  const { buildPacingDigest } = await import("../buildPacingDigest.js")
  const { buildPacingDigestEmailHtml } = await import("../email.js")
  // The data_checks stage log line: no dataQuality key when off.
  const stageLog = async () => {
    const log = console.log
    const lines: string[] = []
    console.log = (line: unknown) => void lines.push(String(line))
    try {
      const built = await buildPacingDigest(NOW)
      const stage = lines.map((l) => { try { return JSON.parse(l) } catch { return null } })
        .find((l) => l?.event === "pacing_digest_stage" && l.stage === "data_checks")
      return { built, stage }
    } finally {
      console.log = log
    }
  }
  const { built: off, stage: offStage } = await stageLog()
  assert.equal("dataQuality" in off, false)
  assert.ok(offStage)
  assert.equal("dataQuality" in offStage, false)
  const dataQuality = { status: "ok", open: 1, overdue: 0, overdueAfterDays: 3, owners: [], href: "" }
  dataQualityImpl = async () => dataQuality
  const { built: on, stage: onStage } = await stageLog()
  assert.equal(onStage.dataQuality, "ok")
  assert.deepEqual(on.dataQuality, dataQuality)
  assert.equal(
    buildPacingDigestEmailHtml({ ...on, builtAt: off.builtAt, dataQuality: undefined }),
    buildPacingDigestEmailHtml(off),
  )
  dataQualityImpl = async () => {
    throw new Error("boom")
  }
  const err = console.error
  console.error = () => {}
  try {
    assert.equal("dataQuality" in (await buildPacingDigest(NOW)), false)
  } finally {
    console.error = err
    dataQualityImpl = async () => null
  }
})
