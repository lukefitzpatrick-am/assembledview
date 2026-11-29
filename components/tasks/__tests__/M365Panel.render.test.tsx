/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { M365_OUTCOME_TEXT, M365PanelView, type M365Status } from "../M365Panel"

const view = (status: M365Status | null, disconnected: string | null = null) =>
  renderToStaticMarkup(
    <M365PanelView
      status={status}
      disconnected={disconnected}
      onDisconnect={() => undefined}
      onSearch={async () => ({ ok: true, items: [] })}
      onNewTask={() => undefined}
    />,
  )

const base: M365Status = { configured: true, connected: false, account: null, features: { mail: false, files: false } }

describe("M365PanelView", () => {
  it("says when the app isn't set up", () => {
    expect(view({ ...base, configured: false })).toContain("isn&#x27;t set up for this app yet")
  })

  it("offers Connect, and after Disconnect the My Apps link", () => {
    const html = view(base, "https://myapps.microsoft.com")
    expect(html).toContain('href="/api/codex/m365/connect"')
    expect(html).toContain('href="https://myapps.microsoft.com"')
  })

  it("when connected: the account, Disconnect, and allow links only for what isn't granted", () => {
    const html = view({ ...base, connected: true, account: "luke@am.example", features: { mail: false, files: true } })
    expect(html).toContain("luke@am.example")
    expect(html).toContain("Disconnect")
    expect(html).toContain('href="/api/codex/m365/connect?feature=mail"')
    expect(html).not.toContain("feature=files")
    expect(html).not.toContain("New task from an email")
  })

  it("with email allowed, offers a new task from an email", () => {
    const html = view({ ...base, connected: true, account: "a@b.c", features: { mail: true, files: false } })
    expect(html).toContain("New task from an email")
    expect(html).toContain('aria-label="Search your email"')
  })

  it("has a message for every callback outcome", () => {
    for (const k of ["connected", "wrong_account", "expired", "declined", "failed", "not_configured", "no_refresh_token"]) {
      expect(M365_OUTCOME_TEXT[k]).toBeTruthy()
    }
  })
})
