/**
 * S7 part 2 (C-390): pacing acts on a line's own tracking type, behind
 * `pacing_reads_tracking_type`. A line with no choice of its own reads as before.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  pacingSkipsFacts,
  pacingTrackingOverride,
  withoutFactSkippedLines,
  withoutNotTrackedLines,
} from "@/lib/delivery/trackingType"
import { FEATURE_DEFINITIONS } from "@/lib/features/registry"
import { mapPgLineItemToSnapshot, type PgLineRowMapped } from "@/lib/snowflake/pgLineItemSnapshotMap"
import { assumeSpendForSnapshotLine, isAssumedSpendLine, type AssumeSpendLine } from "@/lib/spend/assumeSpendRule"
import { assumedExpectedLineFromItem } from "@/lib/spend/assumedExpectedLines"

const radio: AssumeSpendLine = {
  buyType: "spots",
  sourceTable: "media_plan_radio",
  noAdserving: false,
  publisher: null,
  platform: null,
  deliveryMediaCents: 100_000,
}
const social: AssumeSpendLine = { ...radio, buyType: "cpm", sourceTable: "media_plan_social" }

describe("pacingTrackingOverride", () => {
  it("is the line's own choice only with the switch on", () => {
    assert.equal(pacingTrackingOverride({ tracking_type: "assumed" }, true), "assumed")
    assert.equal(pacingTrackingOverride({ trackingType: "not_tracked" }, true), "not_tracked")
    assert.equal(pacingTrackingOverride({ tracking_type: "assumed" }, false), null)
    // No choice of its own: the default is what pacing reads today, so nothing to act on.
    assert.equal(pacingTrackingOverride({ no_adserving: true }, true), null)
    assert.equal(pacingTrackingOverride({ tracking_type: "bogus" }, true), null)
  })

  it("fact readers skip only Assumed and Not tracked", () => {
    assert.equal(pacingSkipsFacts("assumed"), true)
    assert.equal(pacingSkipsFacts("not_tracked"), true)
    assert.equal(pacingSkipsFacts("tracked"), false)
    assert.equal(pacingSkipsFacts("supplier_reported"), false)
    assert.equal(pacingSkipsFacts(null), false)
  })

  it("the composer cut and the dashboard cut follow the switch", () => {
    const rows = [
      { line: { tracking_type: "assumed" } },
      { line: { tracking_type: "not_tracked" } },
      { line: { tracking_type: "tracked" } },
      { line: {} },
    ]
    assert.equal(withoutFactSkippedLines(rows, (r) => r.line, false).length, 4)
    assert.deepEqual(withoutFactSkippedLines(rows, (r) => r.line, true), rows.slice(2))
    const map = { socialMedia: rows.map((r) => r.line) }
    assert.equal(withoutNotTrackedLines(map, false), map)
    assert.equal(withoutNotTrackedLines(map, true).socialMedia.length, 3)
  })

  it("registers the switch off", () => {
    const def = FEATURE_DEFINITIONS.find((d) => d.key === "pacing_reads_tracking_type")
    assert.ok(def)
    assert.equal(def.defaultOn, false)
    assert.equal(FEATURE_DEFINITIONS.find((d) => d.key === "pacing_paced_lines_basis")?.defaultOn, false)
  })
})

describe("the assume spend rule with an override", () => {
  it("no override is today's rule", () => {
    assert.equal(assumeSpendForSnapshotLine(radio), true)
    assert.equal(assumeSpendForSnapshotLine(social), false)
    assert.equal(isAssumedSpendLine(radio, true), false)
  })

  it("Assumed assumes any channel, even with platform rows", () => {
    assert.equal(assumeSpendForSnapshotLine({ ...social, trackingOverride: "assumed" }), true)
    assert.equal(isAssumedSpendLine({ ...social, trackingOverride: "assumed" }, true), true)
  })

  it("Tracked, Supplier reported and Not tracked never assume", () => {
    for (const type of ["tracked", "supplier_reported", "not_tracked"] as const) {
      assert.equal(assumeSpendForSnapshotLine({ ...radio, trackingOverride: type }), false, type)
    }
  })

  it("value-add and zero media still never assume", () => {
    assert.equal(assumeSpendForSnapshotLine({ ...social, buyType: "bonus", trackingOverride: "assumed" }), false)
    assert.equal(assumeSpendForSnapshotLine({ ...social, deliveryMediaCents: 0, trackingOverride: "assumed" }), false)
  })
})

describe("readers pass the override", () => {
  it("the Snowflake line snapshot sends assume_spend from it", () => {
    const base: PgLineRowMapped = {
      id: 1,
      createdAt: null,
      lineItemId: "golf025ra1",
      channel: "radio",
      platform: null,
      buyType: "spots",
      bidStrategy: null,
      fixedCostMedia: false,
      asOfDate: "2026-07-07",
      bursts: [{ budget: 1000, startDate: "2026-07-01", endDate: "2026-07-07" }],
      mbaNumber: "golf025",
    }
    assert.equal(mapPgLineItemToSnapshot(base)?.assume_spend, true)
    assert.equal(mapPgLineItemToSnapshot({ ...base, trackingOverride: "not_tracked" })?.assume_spend, false)
    assert.equal(
      mapPgLineItemToSnapshot({ ...base, channel: "social", lineItemId: "golf025sm1", trackingOverride: "assumed" })
        ?.assume_spend,
      true,
    )
  })

  it("a social line marked Assumed becomes an assumed expected line only with the switch on", () => {
    const item = {
      line_item_id: "golf025sm1",
      buy_type: "cpm",
      tracking_type: "assumed",
      bursts: [{ budget: "$1,000.00", startDate: "2026-10-01", endDate: "2026-10-31" }],
    }
    const args = {
      item,
      sourceTable: "media_plan_social",
      scheduleKey: "social",
      mediaLabel: "Social Media",
      deliveryPresence: true,
    }
    assert.equal(assumedExpectedLineFromItem(args), null)
    assert.equal(assumedExpectedLineFromItem({ ...args, pacingReadsTrackingType: true })?.plannedMedia, 1000)
  })
})
