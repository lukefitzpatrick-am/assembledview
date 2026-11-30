/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { CodexNotesSummaryView } from "@/components/codex-read/CodexNotesSummary"
import { NoteReadView, type NoteView } from "../NoteEditor"
import { DecisionList, type DecisionRow } from "../ScopeDecisions"
import { NoteList } from "../ScopeNotesPanel"
import { ThreadMessages, type ThreadItem } from "../ScopeThread"

const note: NoteView = {
  id: 5,
  title: "Campaign brief",
  owner_email: "olive@x.au",
  owner_name: "Olive",
  current_version: 3,
  version: 2,
  body: "## Objective\n\nSell **more** golf",
  versions: [],
  mbas: ["GOLF025"],
  editing_email: "pat@x.au",
  editing_name: "Pat",
}

describe("NoteReadView", () => {
  it("renders the markdown, an older version, who is editing and the linked MBA", () => {
    const html = renderToStaticMarkup(<NoteReadView note={note} viewerEmail="olive@x.au" />)
    expect(html).toContain("<strong")
    expect(html).toContain("Version 2 of 3 (an older version)")
    expect(html).toContain("Pat is editing")
    expect(html).toContain('href="/mediaplans/mba/GOLF025/edit"')
  })
  it("does not warn the editor about themself", () => {
    expect(renderToStaticMarkup(<NoteReadView note={{ ...note, editing_email: "olive@x.au" }} viewerEmail="olive@x.au" />)).not.toContain("is editing")
  })
})

describe("NoteList", () => {
  it("lists notes with owner and version, and an empty state", () => {
    const html = renderToStaticMarkup(
      <NoteList
        items={[{ id: 1, title: "Wrap", owner_email: "o@x.au", owner_name: "Olive", current_version: 4, updated_at: "2026-11-30 01:00:00+00", editing_email: null, editing_name: null }]}
        onOpen={() => {}}
      />,
    )
    expect(html).toContain("Wrap")
    expect(html).toContain("v4")
    expect(renderToStaticMarkup(<NoteList items={[]} onOpen={() => {}} />)).toContain("No notes yet")
  })
})

describe("DecisionList", () => {
  const base: DecisionRow = {
    id: 1,
    question: "Which channel?",
    options: ["TV", "Radio"],
    choice: "TV",
    rationale: null,
    decided_by_email: "o@x.au",
    decided_by_name: "Olive",
    decided_on: "2026-11-30",
    plan_version_number: 2,
    supersedes_id: null,
    superseded_by_id: 2,
  }
  it("marks a superseded decision and offers Supersede only on the one in force", () => {
    const html = renderToStaticMarkup(<DecisionList items={[{ ...base, id: 2, choice: "Radio", supersedes_id: 1, superseded_by_id: null }, base]} onSupersede={() => {}} />)
    expect(html).toContain("Superseded")
    expect(html).toContain("replaces an earlier decision")
    expect(html).toContain("Plan version 2")
    expect(html.match(/>Supersede</g)?.length).toBe(1)
  })
})

describe("ThreadMessages", () => {
  const msg: ThreadItem = { id: 1, body: "hi", mentions: [], author_email: "o@x.au", author_name: "Olive", created_at: "2026-11-30 01:00:00+00", edited_at: "x", deleted: false }
  it("offers edit only to the author and hides removed text", () => {
    const own = renderToStaticMarkup(<ThreadMessages messages={[msg]} viewerEmail="o@x.au" onEdit={() => {}} onDelete={() => {}} />)
    expect(own).toContain("Edit")
    expect(own).toContain("(edited)")
    expect(renderToStaticMarkup(<ThreadMessages messages={[msg]} viewerEmail="p@x.au" onEdit={() => {}} onDelete={() => {}} />)).not.toContain(">Edit<")
    const gone = renderToStaticMarkup(<ThreadMessages messages={[{ ...msg, body: null, deleted: true }]} viewerEmail="o@x.au" />)
    expect(gone).toContain("Message removed.")
  })
})

describe("CodexNotesSummaryView", () => {
  it("links notes and the thread into Tasks and shows only decisions in force", () => {
    const html = renderToStaticMarkup(
      <CodexNotesSummaryView
        kind="mba"
        refValue="golf025"
        notes={[{ id: 7, title: "Brief" }]}
        decisions={[
          { id: 1, question: "Q", choice: "Old", superseded_by_id: 2 },
          { id: 2, question: "Q", choice: "New", superseded_by_id: null },
        ]}
      />,
    )
    expect(html).toContain('href="/tasks?mba=golf025&amp;note=7"')
    expect(html).toContain('href="/tasks?mba=golf025&amp;thread=1"')
    expect(html).toContain("New")
    expect(html).not.toContain("Old")
  })
  it("is hidden with nothing to show", () => {
    expect(renderToStaticMarkup(<CodexNotesSummaryView kind="client" refValue="4" notes={[]} decisions={[]} />)).toBe("")
  })
})
