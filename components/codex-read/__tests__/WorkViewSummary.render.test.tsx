/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { CampaignPacingRow } from "@/lib/pacing/portfolio/types"
import type { WorkView } from "@/lib/codex/workView"

import { MbaBillingFigures } from "../MbaBillingChip"
import { MbaPacingFigures } from "../MbaPacingChip"
import { WorkViewSummary } from "../WorkViewSummary"

const view: WorkView = {
  kind: "mba",
  ref: "GOLF025",
  client_id: 1,
  meetings: [{ id: 3, title: "Golf weekly", meeting_date: null, transcript_url: null, open_actions: 2 }],
  plans: [{ mba_number: "GOLF025", campaign_name: "Spring", start_date: "2026-09-01", end_date: "2026-12-31", open_tasks: 4 }],
}

describe("WorkViewSummary", () => {
  it("offers pacing on demand per plan and opens Tasks filtered to the MBA", () => {
    const html = renderToStaticMarkup(<WorkViewSummary view={view} label="Work in Tasks" linked={null} showOpenInTasks compact showMeetings={false} />)
    expect(html).toContain('aria-label="Show pacing for GOLF025"')
    expect(html).toContain('aria-label="Show billing for GOLF025"')
    expect(html).toContain('href="/tasks?mba=GOLF025"')
    expect(html).toContain("4 open")
    expect(html).not.toContain("Golf weekly")
  })

  it("opens Tasks filtered to a client", () => {
    const html = renderToStaticMarkup(<WorkViewSummary view={{ ...view, kind: "client", ref: "12" }} label="x" linked={null} showOpenInTasks />)
    expect(html).toContain('href="/tasks?client=12"')
    expect(html).toContain("Golf weekly")
  })
})

describe("MbaPacingFigures", () => {
  const row = { pace: "behind", spendToDate: 2500, budget: 10000, expectedToDate: 5000 } as unknown as CampaignPacingRow
  it("shows the pacing label, spend of budget and the used percent", () => {
    const html = renderToStaticMarkup(<MbaPacingFigures row={row} />)
    expect(html).toContain("Behind")
    expect(html).toContain("(25%)")
  })
  it("leaves the percent out without a budget", () => {
    expect(renderToStaticMarkup(<MbaPacingFigures row={{ ...row, budget: 0 } as CampaignPacingRow} />)).not.toContain("%)")
  })
})

describe("MbaBillingFigures", () => {
  const data = { mba_number: "GOLF025", published: true as const, invoiced_cents: 250000, plan_total_cents: 1000000, invoiced_pct: 25, above_plan_cents: 0 }
  it("shows invoiced of the plan total and the percent", () => {
    const html = renderToStaticMarkup(<MbaBillingFigures data={data} />)
    expect(html).toContain("invoiced of")
    expect(html).toContain("(25%)")
    expect(html).not.toContain("above plan")
  })
  it("warns when invoiced is above plan", () => {
    const html = renderToStaticMarkup(<MbaBillingFigures data={{ ...data, invoiced_cents: 1050000, invoiced_pct: 105, above_plan_cents: 50000 }} />)
    expect(html).toContain("above plan")
    expect(html).toContain("(105%)")
  })
  it("says when there is no published plan", () => {
    expect(renderToStaticMarkup(<MbaBillingFigures data={{ mba_number: "X", published: false }} />)).toContain("No published plan")
  })
})
