/** @vitest-environment jsdom */
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { applyPlanEditOps, planEditFingerprint } from "@/lib/ava/lineItems/planEditOps"
import type { AvaPlanEdits } from "@/lib/ava/tools/types"

import { usePlanEditBridge } from "../planEdits"

type Rows = Record<string, unknown>[]

const edits = (): AvaPlanEdits => {
  const r = applyPlanEditOps(
    [],
    [{ type: "add_line", channel: "socialMedia", startMonth: "2027-02", endMonth: "2027-03", cents: 100_000, setup: { platform: "Meta" } } as never],
  )
  return { createdAt: Date.now(), fingerprints: { socialMedia: planEditFingerprint([]) }, changes: r.changes, refusals: [], campaign: null } as AvaPlanEdits
}

let apply: (e: AvaPlanEdits) => Promise<string>

/** The page: `wipe` plays the old fault, the container emptying the lines just after loading them. */
function Page({ wipe }: { wipe: boolean }) {
  const [social, setSocial] = useState<Rows>([])
  const [on, setOn] = useState(false)
  const empty = { mediaLineItems: [] as unknown[] }
  const channels = new Proxy({} as never, { get: (_t, k) => (k === "socialMedia" ? { mediaLineItems: social } : empty) })
  const bridge = usePlanEditBridge({
    channels,
    isOn: (k) => k === "socialMedia" && on,
    switchOn: () => setOn(true),
    getCampaignDates: () => ({ start: null, end: null }),
    setCampaignDates: () => {},
    hydrate: (_k, rows) => {
      setSocial(rows)
      if (wipe) setTimeout(() => setSocial([]), 150)
    },
  })
  apply = bridge.applyPlanEdits
  return null
}

describe("Ava's Apply says added only when the form shows the lines", () => {
  let root: Root
  let el: HTMLDivElement
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    el = document.createElement("div")
    document.body.appendChild(el)
    root = createRoot(el)
  })
  afterEach(() => {
    act(() => root.unmount())
    el.remove()
    vi.useRealTimers()
  })

  async function run(wipe: boolean) {
    act(() => root.render(<Page wipe={wipe} />))
    let note = ""
    let p: Promise<unknown> = Promise.resolve()
    act(() => {
      p = apply(edits()).then((n) => (note = n))
    })
    // Each step its own act so the page re-renders between the bridge's looks.
    for (let i = 0; i < 70; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(100)))
    await p
    return note
  }

  it("lines that land: added", async () => {
    expect(await run(false)).toMatch(/^Added 1 line on the form/)
  })

  it("lines the form drops again: says so, never added", async () => {
    const note = await run(true)
    expect(note).toMatch(/Social lines aren't showing on the form/)
    expect(note).not.toMatch(/Added/)
  })
})
