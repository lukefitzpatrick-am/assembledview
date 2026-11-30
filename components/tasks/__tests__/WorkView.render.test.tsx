/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { WorkView } from "@/lib/codex/workViewRepo"

import { WorkViewCardView } from "../WorkViewCard"

const view: WorkView = {
  kind: "client",
  ref: "12",
  client_id: 12,
  meetings: [{ id: 3, title: "Golf weekly", meeting_date: "2026-11-20T00:00:00Z", transcript_url: "https://app.fireflies.ai/view/x", open_actions: 4 }],
  plans: [{ mba_number: "golf025", campaign_name: "Spring", start_date: "2026-09-01", end_date: null, open_tasks: 2 }],
}

describe("WorkViewCardView", () => {
  it("shows plans with open counts and links to the plan", () => {
    const html = renderToStaticMarkup(<WorkViewCardView view={view} label="Golf Club" linked={null} />)
    expect(html).toContain("Golf Club")
    expect(html).toContain('href="/mediaplans/mba/golf025/edit"')
    expect(html).toContain("to open · 2 open")
  })

  it("shows meetings with open actions, transcripts in a new tab", () => {
    const html = renderToStaticMarkup(<WorkViewCardView view={view} label="Golf Club" linked={null} />)
    expect(html).toContain("Golf weekly")
    expect(html).toContain("4 open")
    expect(html).toContain('target="_blank"')
  })

  it("lists linked tasks only when there are some", () => {
    expect(renderToStaticMarkup(<WorkViewCardView view={view} label="x" linked={[]} />)).not.toContain("Linked tasks")
    const html = renderToStaticMarkup(<WorkViewCardView view={view} label="x" linked={[{ id: 9, title: "Send IO", status: "done" }]} />)
    expect(html).toContain('href="/tasks/9"')
    expect(html).toContain("Send IO (done)")
  })

  it("says so when there are no plans or meetings", () => {
    const html = renderToStaticMarkup(<WorkViewCardView view={{ ...view, plans: [], meetings: [] }} label="x" linked={null} />)
    expect(html).toContain("No current plans.")
    expect(html).toContain("No meetings yet.")
  })
})
