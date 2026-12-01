/**
 * C-355: a loaded burst whose end is before its start shows the message on the
 * shared container card. A loaded line starts collapsed, which hides the burst
 * rows, so the collapsed card shows the message once; open, it sits under the
 * burst's dates. A refused save focuses it with no toast (`showSaveStop`).
 *
 * @vitest-environment jsdom
 */
import "@/lib/testing/melbourneZone"

import { act, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { planSavePreflight, showSaveStop } from "@/app/mediaplans/_form/savePreflight"
import { Announcer } from "@/components/ui/announcer"
import { END_BEFORE_START_MESSAGE } from "@/lib/mediaplan/dateOrder"
import { resetWeekStartsOnStore } from "@/lib/mediaplan/useWeekStartsOn"

vi.mock("@/contexts/MediaPlanContext", () => ({
  useMediaPlanContext: () => ({ mbaNumber: "tst001", setMbaNumber: () => {} }),
}))

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getPublishersForSearch: async () => [{ id: 1, publisher_name: "Google" }],
  getPublishersForSocialMedia: async () => [{ id: 2, publisher_name: "Meta" }],
}))

const { default: SearchContainer } = await import(
  "@/components/media-containers/SearchContainer"
)
const { default: SocialMediaContainer } = await import(
  "@/components/media-containers/SocialMediaContainer"
)

type Channel = {
  name: string
  Component: ComponentType<any>
  props: Record<string, unknown>
  code: string
}

const CHANNELS: Channel[] = [
  { name: "search", Component: SearchContainer, props: { feesearch: 10 }, code: "SE" },
  {
    name: "social media",
    Component: SocialMediaContainer,
    props: { feesocial: 10, onSocialMediaLineItemsChange: () => {} },
    code: "SM",
  },
]

const noop = () => {}

async function settle(ms = 400) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

describe.each(CHANNELS)("$name burst dates out of order (C-355)", (channel) => {
  let host: HTMLDivElement
  let root: Root

  beforeAll(() => {
    if (!("ResizeObserver" in globalThis)) {
      ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
  })

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    window.localStorage.clear()
    resetWeekStartsOnStore()
    host = document.createElement("div")
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  function render(bursts: Array<Record<string, unknown>>) {
    const { Component } = channel
    const line = {
      line_item_id: `tst001${channel.code}1`,
      line_item: 1,
      platform: "Google",
      buy_type: "cpc",
      bursts,
    }
    act(() => {
      root.render(
        <>
          <Announcer />
          <Component
            clientId="client-1"
            {...channel.props}
            onTotalMediaChange={noop}
            onBurstsChange={noop}
            onInvestmentChange={noop}
            onLineItemsChange={noop}
            onMediaLineItemsChange={noop}
            campaignStartDate={new Date(2026, 0, 5)}
            campaignEndDate={new Date(2026, 2, 31)}
            campaignBudget={0}
            campaignId=""
            mediaTypes={[]}
            initialLineItems={[line]}
          />
        </>,
      )
    })
  }

  const messages = () => host.querySelectorAll<HTMLElement>("[data-date-order-error]")

  it("shows the message collapsed and under the burst when open; the save stop focuses it with no toast", async () => {
    render([
      { budget: "100", buyAmount: "1", startDate: "2026-02-01", endDate: "2026-02-20" },
      { budget: "100", buyAmount: "1", startDate: "2026-02-10", endDate: "2026-02-01" },
    ])
    await settle()
    expect(messages()).toHaveLength(1)
    expect(messages()[0].textContent).toBe(END_BEFORE_START_MESSAGE)

    const toast = vi.fn()
    act(() => showSaveStop(planSavePreflight({
      mode: "create",
      clientsError: null,
      clientsBlocked: false,
      datesOutOfOrder: true,
      saveInFlight: false,
      mbaNumberPending: false,
      mbaNumberProblem: null,
    })!, toast))
    expect(toast).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(messages()[0])

    const toggle = host.querySelector(
      'button[aria-label^="Expand details for "][aria-label$=" line item 1"]',
    ) as HTMLButtonElement
    act(() => toggle.click())
    await settle()
    expect(messages()).toHaveLength(1)
  }, 30_000)

  it("shows nothing when every burst is in order", async () => {
    render([{ budget: "100", buyAmount: "1", startDate: "2026-02-01", endDate: "2026-02-01" }])
    await settle()
    expect(messages()).toHaveLength(0)
  }, 30_000)
})
