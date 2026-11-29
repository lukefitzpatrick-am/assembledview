/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { TriageGroup, TriageTask } from "@/lib/codex/triage"

import { TriageView, type TriageData, type TriagePending } from "../TriagePanel"

const now = new Date("2026-11-29T00:00:00Z")

const task = (id: number, last: string, over: Partial<TriageTask> = {}): TriageTask => ({
  id, title: `Action ${id}`, status: "todo", assignee_email: "brad@x.au", assignee_name: "Brad", client_id: 1,
  mba_number: null, created_at: last, last_activity_at: last, note_id: 10, ...over,
})

const group: TriageGroup = {
  assignee_email: "brad@x.au",
  assignee_name: "Brad",
  count: 2,
  meetings: [
    {
      note_id: 10,
      title: "Golf weekly",
      meeting_date: "2026-10-01T00:00:00Z",
      client_id: 1,
      tasks: [task(1, "2026-10-01T00:00:00Z"), task(2, "2026-11-25T00:00:00Z", { mba_number: "golf025" })],
      suggested: [{ mba_number: "golf025", campaign_name: "Spring", client_id: 1, start_date: "2026-09-01", end_date: null }],
    },
  ],
}

const data: TriageData = { groups: [group], total: 2, truncated: false }

const view = (over: { selected?: number[]; pending?: TriagePending | null; d?: TriageData } = {}) =>
  renderToStaticMarkup(
    <TriageView
      data={over.d ?? data}
      people={[{ email: "luke@x.au", name: "Luke" }]}
      now={now}
      selected={new Set(over.selected ?? [])}
      onSelect={() => undefined}
      onClear={() => undefined}
      pending={over.pending ?? null}
      onPropose={() => undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
    />,
  )

describe("TriageView", () => {
  it("counts the stale tasks before selecting them", () => {
    expect(view()).toContain("Select 1 older than 30 days")
  })

  it("shows the person, their count and meetings, collapsed", () => {
    const html = view()
    expect(html).toContain("Brad")
    expect(html).toContain("2 in 1 meeting")
    expect(html).not.toContain("Golf weekly")
  })

  it("shows bulk actions only with a selection", () => {
    expect(view()).not.toContain("selected</span>")
    const html = view({ selected: [1, 2] })
    expect(html).toContain("2 selected")
    expect(html).toContain("Reassign")
  })

  it("asks to confirm each change with its count", () => {
    expect(view({ pending: { kind: "close", ids: [1, 2] } })).toContain("Close 2 tasks?")
    expect(view({ pending: { kind: "reassign", ids: [1], person: { email: "luke@x.au", name: "Luke" } } })).toContain("Reassign 1 task to Luke?")
    expect(
      view({ pending: { kind: "mba", ids: [1, 2], plan: group.meetings[0].suggested[0] } }),
    ).toContain("Set MBA golf025 on 2 tasks?")
  })

  it("says when there is nothing to triage", () => {
    expect(view({ d: { groups: [], total: 0, truncated: false } })).toContain("Nothing to triage")
  })
})
