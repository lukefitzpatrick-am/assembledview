/** @vitest-environment jsdom */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RelabelsClient } from "../RelabelsClient"

const PREVIEW = {
  channel: "Social - Meta",
  platformEntityId: "120200001",
  entityName: "SA Awareness",
  lineItemId: "pgaaus015sm3",
  mbaNumber: "pgaaus015",
  dateFrom: null,
  dateTo: null,
  cardChannel: "social",
  targetCardChannel: "social",
  moves: [{ previousLineItemId: null, dateFrom: "2026-10-02", dateTo: "2026-10-30", dayCount: 29, spend: 100, impressions: 1000, rows: 29 }],
  rowsMoving: 29,
  spendMoving: 100,
  daysMoving: 29,
  warnings: [],
  blocks: [],
  state: "apply",
  duplicateOldNameDays: [],
  activeMap: null,
  publishedLine: null,
}

const OFFER = { campaignName: "PGA_AU_2026_Tour", clientId: 7, clientName: "PGA", refusal: null }

type Answer = { status?: number; body: unknown }

describe("RelabelsClient: the Save as a client alias tick is retired (Q562)", () => {
  let container: HTMLDivElement
  let root: Root
  let previewAnswer: unknown
  let applyAnswer: Answer
  let applyBodies: Record<string, unknown>[]

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    previewAnswer = { preview: PREVIEW, clientAlias: OFFER }
    applyAnswer = { body: { result: { relabelId: 1 }, preview: PREVIEW } }
    applyBodies = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes("/api/pacing/relabels/preview")) return { ok: true, status: 200, json: async () => previewAnswer }
        if (url.includes("/api/pacing/relabels/apply")) {
          applyBodies.push(JSON.parse(String(init?.body)))
          const status = applyAnswer.status ?? 200
          return { ok: status < 400, status, json: async () => applyAnswer.body }
        }
        return { ok: true, status: 200, json: async () => ({ placements: [], relabels: [], drift: [] }) }
      }),
    )
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  async function settle() {
    await act(async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
  }

  const button = (text: string) => [...container.querySelectorAll("button")].find((el) => el.textContent === text)!

  async function openAndPreview() {
    act(() => {
      root.render(
        <RelabelsClient initial={{ tab: "new", channel: "Social - Meta", entity: "120200001", line: "pgaaus015sm3", mba: "pgaaus015" }} />,
      )
    })
    await settle()
    const reason = container.querySelector<HTMLTextAreaElement>("#relabel-reason")!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reason, "supplier code")
      reason.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => {
      button("Preview").click()
    })
    await settle()
  }

  const tick = () => container.querySelector<HTMLInputElement>("#relabel-save-alias")

  it("no tick even when a preview carries an offer, and the apply body has no saveClientAlias", async () => {
    await openAndPreview()
    expect(tick()).toBeNull()
    await act(async () => button("Apply").click())
    await settle()
    expect(Object.keys(applyBodies[0]!).sort()).toEqual(
      ["acknowledgeWarnings", "channel", "dateFrom", "dateTo", "lineItemId", "platformEntityId", "reason", "saveAsRequest"],
    )
  })
})
