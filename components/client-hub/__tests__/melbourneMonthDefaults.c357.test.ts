/**
 * C-357: the client hub's "this month" defaults are the Melbourne month, not
 * the viewer's. The runner is in UTC, where 31 Oct 14:00 is still October;
 * in Melbourne it is 1 Nov 01:00 AEDT.
 */
import { describe, expect, it } from "vitest"

import { buildMonthYearOptions } from "@/components/client-hub/ClientFinanceExcelExportDialog"
import { threeMonthKeysFromNow } from "@/components/client-hub/UpcomingBillingSection"

const MELBOURNE_NOVEMBER_UTC_OCTOBER = new Date("2026-10-31T14:00:00Z")

describe("C-357 client hub month defaults", () => {
  it("upcoming billing starts at the Melbourne month", () => {
    expect(threeMonthKeysFromNow(MELBOURNE_NOVEMBER_UTC_OCTOBER)).toEqual(["2026-11", "2026-12", "2027-01"])
  })

  it("the export's options centre on the Melbourne month", () => {
    const options = buildMonthYearOptions(MELBOURNE_NOVEMBER_UTC_OCTOBER)
    expect(options).toHaveLength(25)
    expect(options[12]).toEqual({ label: "November 2026", value: "2026-11", year: 2026, month: 11 })
    expect(options[0]!.value).toBe("2025-11")
    expect(options[24]!.value).toBe("2027-11")
  })
})
