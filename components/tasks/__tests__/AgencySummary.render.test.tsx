import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { AgencySummaryView } from "../AgencySummary"
import { LookingAt } from "../LookingAt"
import { buildAgencySummary } from "@/lib/codex/agencySummary"

const data = buildAgencySummary(
  [
    { client_id: 7, email: "luke@x.au", status: "todo", bucket: "overdue", n: 2, minutes: 41 * 60, no_estimate: 1 },
    { client_id: null, email: null, status: "waiting", bucket: "none", n: 1, minutes: 60, no_estimate: 1 },
  ],
  [{ email: "luke@x.au", name: "Luke", hours: 30 }],
  "2026-12-16",
  "2026-12-20"
)
const noop = () => {}

describe("AgencySummaryView", () => {
  it("shows the tiles, both tables and a red bar when over the week", () => {
    const html = renderToStaticMarkup(
      <AgencySummaryView data={data} clientName={() => "Krusty Krab"} inboxCount={5} onClient={noop} onPerson={noop} onInbox={noop} />
    )
    expect(html).toContain("Agency summary")
    expect(html).toContain("Estimated hours this week")
    expect(html).toContain("of 30h team time")
    expect(html).toContain("Krusty Krab")
    expect(html).toContain("No client (agency)")
    expect(html).toContain("Luke 2")
    expect(html).toContain("No one 1")
    expect(html).toContain('data-band="over"')
    expect(html).toContain("41h / 30h")
  })
})

describe("LookingAt Agency", () => {
  it("offers Agency when allowed", () => {
    const html = renderToStaticMarkup(<LookingAt value="agency" clientId="" clients={[]} agency onMe={noop} onClient={noop} />)
    expect(html).toContain("Agency")
  })
})
