import assert from "node:assert/strict"
import test from "node:test"

import { decideShellLoad, type ShellForCreate } from "@/app/mediaplans/_form/shellMaster"
import { expandSeedDueDates, CAMPAIGN_PROFILE } from "@/lib/codex/seedTasks"
import { createCampaignHref, homeShellCampaigns, shellListRows } from "../listRows"

const shell = { masterId: 99, mba: "krusty012", clientName: "Krusty Krab", campaignName: "Patty Launch", status: "planned", start: "2027-02-01", end: "2027-03-31", budgetCents: 5_000_000, createdAt: "2026-12-10T00:00:00Z", responseDue: "2027-01-10" }

test("list rows: negative id, version 0, Planned, links to the campaign page; known MBAs skipped", () => {
  const rows = shellListRows([shell], new Set())
  assert.equal(rows[0].id, -99)
  assert.equal(rows[0].version_number, 0)
  assert.equal(rows[0].campaign_status, "planned")
  assert.equal(rows[0].mp_campaignbudget, 50000)
  assert.equal(shellListRows([shell], new Set(["krusty012"])).length, 0)
})

test("home: shells, Mine applies, cancelled hidden, 30 days with no plan says so", () => {
  const now = Date.parse("2026-12-11T00:00:00Z")
  assert.equal(homeShellCampaigns([shell], now)[0].href, "/mediaplans/mba/krusty012")
  assert.equal(homeShellCampaigns([shell], now, () => false).length, 0)
  assert.equal(homeShellCampaigns([{ ...shell, status: "cancelled" }], now).length, 0)
  assert.match(homeShellCampaigns([shell], Date.parse("2027-01-15T00:00:00Z"))[0].status, /No plan after 36 days/)
  assert.equal(createCampaignHref(true), "/mediaplans/new")
  assert.equal(createCampaignHref(false), "/mediaplans/create")
})

test("tasks: pre-response rows dated from the response date, in order; the rest unchanged", () => {
  const rows = expandSeedDueDates({ profile: CAMPAIGN_PROFILE, campaignStart: "2027-02-01", campaignEnd: "2027-03-31", responseDue: "2027-01-10" })
  const due = Object.fromEntries(rows.map((r) => [r.label, r.dueYmd]))
  assert.equal(due["Client plan presentation"], "2027-01-10")
  assert.equal(due["Confirm brief and objectives"], "2026-12-27")
  assert.ok(due["Confirm brief and objectives"] < due["Issue media briefs"] && due["Issue media briefs"] < due["Collate publisher responses"])
  assert.equal(due["Issue MBA and obtain PO"], "2027-01-27")
  const without = expandSeedDueDates({ profile: CAMPAIGN_PROFILE, campaignStart: "2027-02-01", campaignEnd: "2027-03-31" })
  assert.equal(Object.fromEntries(without.map((r) => [r.label, r.dueYmd]))["Client plan presentation"], "2027-01-25")
})

test("Start the plan: fill a shell, send a planned campaign with a version to edit, refuse cancelled", () => {
  const s: ShellForCreate = { masterId: 99, mba: "krusty012", clientId: 7, clientName: "Krusty Krab", clientCode: "krusty", campaignName: "Patty Launch", status: "planned", start: "2027-02-01", end: "2027-03-31", budgetCents: 123456, hasVersion: false }
  const fill = decideShellLoad(s)
  assert.equal(fill.kind, "fill")
  assert.equal(fill.kind === "fill" && fill.values.budgetDollars, 1234.56)
  assert.deepEqual(decideShellLoad({ ...s, hasVersion: true }), { kind: "redirect", to: "/mediaplans/mba/krusty012/edit" })
  const c = decideShellLoad({ ...s, status: "Cancelled" })
  assert.equal(c.kind === "redirect" && c.to, "/mediaplans/mba/krusty012")
  assert.equal(decideShellLoad(null).kind, "error")
})
