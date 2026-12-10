import { describe, expect, it } from "vitest"

import { OPTIMISATION_IMPORT_KIND, parseOptimisationImport, summariseOptimisations, type OptimisationDayRow } from "@/lib/screen/optimisations"
import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { findMoney } from "@/lib/screen/types"

const TODAY = "2026-12-11"

function file(rows: unknown[]) {
  return { kind: OPTIMISATION_IMPORT_KIND, version: 1, generatedAt: "2026-12-11T00:00:00Z", rows }
}

function row(over: Partial<OptimisationDayRow> = {}): OptimisationDayRow {
  return { day: "2026-12-10", platform: "meta", accountId: "384643372390015", accountName: "Jayco Australia", humanChanges: 4, ...over }
}

describe("parseOptimisationImport", () => {
  it("accepts a file and tidies account names", () => {
    const out = parseOptimisationImport(file([row({ accountName: "  Jayco   Australia " })]), TODAY)
    expect(out).toEqual({ ok: true, rows: [row()] })
  })

  it("refuses the wrong kind, a future day, a very old day and a repeated row", () => {
    expect(parseOptimisationImport({ ...file([row()]), kind: "other" }, TODAY).ok).toBe(false)
    expect(parseOptimisationImport(file([row({ day: "2026-12-12" })]), TODAY)).toEqual({ ok: false, error: "2026-12-12 is in the future" })
    expect(parseOptimisationImport(file([row({ day: "2025-01-01" })]), TODAY).ok).toBe(false)
    expect(parseOptimisationImport(file([row(), row()]), TODAY).ok).toBe(false)
  })

  it("refuses a bad account id or a negative count", () => {
    expect(parseOptimisationImport(file([row({ accountId: "act_123" })]), TODAY).ok).toBe(false)
    expect(parseOptimisationImport(file([row({ humanChanges: -1 })]), TODAY).ok).toBe(false)
  })

  it("replaces an account name carrying a dollar figure (D1)", () => {
    const out = parseOptimisationImport(file([row({ accountName: "Promo $500 budget" })]), TODAY)
    expect(out.ok && out.rows[0]!.accountName).toBe("Ad account")
  })
})

describe("summariseOptimisations", () => {
  it("sums the 7 days to the newest day, against the 7 before, by platform and account", () => {
    const s = summariseOptimisations(
      [
        row({ day: "2026-12-10", humanChanges: 10 }),
        row({ day: "2026-12-04", platform: "google_ads", accountId: "123-456-7890", accountName: "Jayco Australia", humanChanges: 5 }),
        row({ day: "2026-12-08", accountId: "1", accountName: "Golf Australia", humanChanges: 3 }),
        row({ day: "2026-12-09", accountId: "2", accountName: "Quiet", humanChanges: 0 }),
        row({ day: "2026-12-03", humanChanges: 9 }),
        row({ day: "2026-11-20", humanChanges: 100 }),
      ],
      TODAY,
    )
    expect(s).toEqual({
      throughDate: "2026-12-10",
      last7Days: 18,
      prior7Days: 9,
      byPlatform: [
        { platform: "google_ads", label: "Google Ads", changes: 5 },
        { platform: "meta", label: "Meta", changes: 13 },
      ],
      topAccounts: [
        { name: "Jayco Australia", changes: 15 },
        { name: "Golf Australia", changes: 3 },
      ],
      accounts: 2,
    })
  })

  it("has no comparison when nothing was imported for the week before", () => {
    expect(summariseOptimisations([row()], TODAY)?.prior7Days).toBeNull()
  })

  it("is null when nothing was imported in the last 14 days", () => {
    expect(summariseOptimisations([row({ day: "2026-11-20" })], TODAY)).toBeNull()
    expect(summariseOptimisations([], TODAY)).toBeNull()
  })

  it("rides in the snapshot with no money", () => {
    const optimisations = summariseOptimisations([row()], TODAY)
    const snap = buildScreenSnapshot({ today: TODAY, builtAt: "2026-12-11T00:00:00Z", campaigns: [], livePublishers: [], pacing: null, optimisations })
    expect(snap.optimisations?.last7Days).toBe(4)
    expect(findMoney(snap)).toEqual([])
  })
})
