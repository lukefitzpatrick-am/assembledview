/**
 * @vitest-environment jsdom
 *
 * Ask AVA for a draft (Codex phase 4): the draft shows only here, can be
 * edited, Post hands the edited text to the comment poster, Discard drops it,
 * and a refusal shows the server's message.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AskAvaDraft } from "../AskAvaDraft"

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.includes(text))!

describe("AskAvaDraft", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it("asks with the chosen kind, shows the draft, posts the edited text, then clears", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ draft: "Pacing is on track." }) }))
    vi.stubGlobal("fetch", fetchMock)
    const onPost = vi.fn(async () => true)
    act(() => root.render(<AskAvaDraft taskId={5} onPost={onPost} />))
    const select = container.querySelector("select")!
    act(() => {
      select.value = "summary"
      select.dispatchEvent(new Event("change", { bubbles: true }))
    })
    act(() => button("Ask AVA for a draft").click())
    await flush()
    expect(fetchMock).toHaveBeenCalledWith("/api/codex/tasks/5/ava-draft", expect.objectContaining({ method: "POST", body: JSON.stringify({ kind: "summary" }) }))
    expect(container.textContent).toContain("Only you can see this")
    const area = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="AVA draft text"]')!
    expect(area.value).toBe("Pacing is on track.")
    act(() => button("Post as my comment").click())
    await flush()
    expect(onPost).toHaveBeenCalledWith("Pacing is on track.")
    expect(container.querySelector("textarea")).toBeNull()
  })

  it("Discard drops the draft without posting; a refusal shows its message", async () => {
    let refuse = false
    vi.stubGlobal("fetch", vi.fn(async () => (refuse ? { ok: false, status: 409, json: async () => ({ message: "AVA has used this month's A$150 for Tasks." }) } : { ok: true, status: 200, json: async () => ({ draft: "x" }) })))
    const onPost = vi.fn(async () => true)
    act(() => root.render(<AskAvaDraft taskId={5} onPost={onPost} />))
    act(() => button("Ask AVA for a draft").click())
    await flush()
    act(() => button("Discard").click())
    expect(container.querySelector("textarea")).toBeNull()
    expect(onPost).not.toHaveBeenCalled()
    refuse = true
    act(() => button("Ask AVA for a draft").click())
    await flush()
    expect(container.textContent).toContain("A$150")
  })
})
