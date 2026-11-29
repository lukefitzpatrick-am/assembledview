/**
 * C-357: the "this calendar month" dashboard template uses the Melbourne
 * month, not the viewer's. The runner is in UTC, where 31 Oct 14:00 is still
 * October; in Melbourne it is 1 Nov 01:00 AEDT.
 */
import { describe, expect, it } from "vitest"

import {
  buildFiltersForTemplate,
  describeDashboardTimeRange,
  executiveOverviewTemplate,
} from "@/components/dashboard/templates"

const MELBOURNE_NOVEMBER_UTC_OCTOBER = new Date("2026-10-31T14:00:00Z")

describe("C-357 dashboard template month", () => {
  it("filters and describes the Melbourne month", () => {
    const template = { ...executiveOverviewTemplate, timeRange: "this_calendar_month" as const }
    expect(buildFiltersForTemplate(template, MELBOURNE_NOVEMBER_UTC_OCTOBER).month).toBe("November 2026")
    expect(describeDashboardTimeRange("this_calendar_month", MELBOURNE_NOVEMBER_UTC_OCTOBER)).toContain("(November 2026)")
  })
})
