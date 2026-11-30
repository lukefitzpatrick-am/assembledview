/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { CodexLink } from "@/lib/codex/links"

import { TaskLinksPanelView, linkHref, linkText } from "../TaskLinksPanel"

const link = (id: number, to_kind: CodexLink["to_kind"], to_ref: string, label: string | null = null): CodexLink => ({
  id, from_kind: "task", from_id: 7, to_kind, to_ref, label, owner_email: null, created_by_email: "luke@x.au", created_at: "",
})

const view = (links: CodexLink[]) =>
  renderToStaticMarkup(<TaskLinksPanelView links={links} onAdd={async () => true} onRemove={() => undefined} />)

describe("TaskLinksPanelView", () => {
  it("says what links are for when there are none", () => {
    expect(view([])).toContain("Link the client, MBA, plan line, meeting or file this task is about.")
  })

  it("opens app links in place and web links in a new tab", () => {
    const html = view([link(1, "mba", "golf025"), link(2, "url", "https://assembled.sharepoint.com/io.pdf", "Signed IO")])
    expect(html).toContain('href="/mediaplans/mba/golf025/edit"')
    expect(html).toContain('href="https://assembled.sharepoint.com/io.pdf"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain("Signed IO")
    expect(html).toContain('aria-label="Remove link Signed IO"')
  })

  it("shows targets without a page as text", () => {
    const html = view([link(3, "line", "golf025-DD-3")])
    expect(html).toContain("Plan line golf025-DD-3")
    expect(html).not.toContain('href="golf025')
  })
})

describe("Microsoft 365 links", () => {
  it("shows an owner-only item as private to its owner, with no way to open it", () => {
    const html = view([{ ...link(4, "m365_mail", "", null), owner_email: "luke.fitz@x.au", private: true }])
    expect(html).toContain("Email (private to Luke Fitz)")
    expect(html).not.toContain("href=")
  })

  it("shows a file or Teams message by its label with an open button, never its stored ref", () => {
    const html = view([link(5, "m365_file", "site:b!D/01I", "IO.pdf"), link(6, "m365_message", "https://teams.microsoft.com/l/message/a/1")])
    expect(html).toContain("IO.pdf")
    expect(html).toContain("Teams message")
    expect(html).not.toContain("site:b!D/01I")
    expect(html).toContain("<button")
  })
})

describe("link helpers", () => {
  it("builds hrefs per kind", () => {
    expect(linkHref({ to_kind: "client", to_ref: "12" })).toBe("/tasks?client=12")
    expect(linkHref({ to_kind: "task", to_ref: "9" })).toBe("/tasks/9")
    expect(linkHref({ to_kind: "mba", to_ref: "Historical OX001" })).toBe("/mediaplans/mba/Historical%20OX001/edit")
    expect(linkHref({ to_kind: "billing", to_ref: "4" })).toBeNull()
    expect(linkHref({ to_kind: "meeting", to_ref: "4" })).toBeNull()
  })

  it("names a web link by its host when it has no label", () => {
    expect(linkText({ to_kind: "url", to_ref: "https://x.sharepoint.com/a", label: null })).toBe("x.sharepoint.com")
    expect(linkText({ to_kind: "client", to_ref: "12", label: null })).toBe("Client 12")
  })
})
