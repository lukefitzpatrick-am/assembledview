/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { fromBell, fromProposals, mergeInbox } from "@/lib/codex/inboxV2"

import { InboxV2View } from "../InboxV2Panel"

const entries = mergeInbox(
  fromProposals([{ note_id: 1, meeting_title: "Golf weekly", proposals: [{ id: 5, proposed_title: "Send IO", proposed_assignee_email: null, proposed_mba_number: null, possible_duplicate: false, created_at: "2026-11-27T00:00:00Z" }] }]),
  fromBell([{ id: 7, task_id: 9, task_title: "Brief", text: "Luke mentioned you on Brief", created_at: "2026-11-28T00:00:00Z", read_at: null }]),
)

const view = (cursor = 0) =>
  renderToStaticMarkup(<InboxV2View entries={entries} cursor={cursor} onPick={() => undefined} onAct={() => undefined} />)

describe("InboxV2View", () => {
  it("lists each kind with its own actions", () => {
    const html = view()
    expect(html).toContain("AVA suggestion")
    expect(html).toContain("Accept")
    expect(html).toContain('aria-label="Dismiss Send IO"')
    expect(html).toContain('aria-label="Mark read: Luke mentioned you on Brief"')
    expect(html).toContain('href="/tasks/9"')
  })

  it("marks the cursor row as selected", () => {
    expect(view(1)).toMatch(/aria-selected="true"[^>]*>.*Send IO/)
  })

  it("says when nothing needs you", () => {
    expect(renderToStaticMarkup(<InboxV2View entries={[]} cursor={-1} onPick={() => undefined} onAct={() => undefined} />)).toContain("Nothing needs you right now.")
  })
})
