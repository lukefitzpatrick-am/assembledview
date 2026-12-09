/**
 * The Campaigns table row must offer the same actions as the Campaigns card
 * (Open with the version choice, Download with the MBA and media plan).
 * A 10 Oct table restyle dropped them silently; this keeps the two in step.
 *
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { CampaignListActions } from "@/components/mediaplans/CampaignListActions"
import { DashboardCampaignPlanCard } from "@/components/dashboard/DashboardEntityCards"
import { resetCampaignDocumentsCacheForTests } from "@/components/campaign/CampaignRowActions"

const plan = {
  id: 1,
  mba_number: "krusty001",
  version_number: 3,
  mp_client_name: "Krusty Krab",
  campaign_name: "Krabby Patty Summer",
  published_version_id: 7,
}

function buttons(el: HTMLElement) {
  return [...el.querySelectorAll("button")].map((b) => ({
    label: b.textContent?.trim(),
    disabled: b.disabled,
  }))
}

async function menuItems(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!
  await act(async () => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
    button.click()
  })
  const items = [...document.body.querySelectorAll("[role='menuitem']")].map((m) =>
    m.textContent?.replace(/\s+/g, " ").trim(),
  )
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  })
  return items
}

describe("Campaigns table row actions match the card", () => {
  let card: HTMLDivElement
  let row: HTMLDivElement
  let roots: Root[]

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false
      Element.prototype.setPointerCapture = () => undefined
      Element.prototype.releasePointerCapture = () => undefined
    }
    resetCampaignDocumentsCacheForTests()
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})))
    card = document.body.appendChild(document.createElement("div"))
    row = document.body.appendChild(document.createElement("div"))
    roots = [createRoot(card), createRoot(row)]
    act(() => {
      roots[0].render(
        <DashboardCampaignPlanCard
          plan={{
            id: plan.id,
            mp_clientname: plan.mp_client_name,
            mp_campaignname: plan.campaign_name,
            mp_mba_number: plan.mba_number,
            mp_version: plan.version_number,
            mp_campaignstatus: "booked",
            mp_campaigndates_start: "2027-01-01",
            mp_campaigndates_end: "2027-03-31",
            mp_campaignbudget: 1000,
            published_version_id: plan.published_version_id,
          }}
          formatDate={(d) => d}
          formatCurrency={(n) => String(n)}
          mediaTypeTags={null}
          showStatus={false}
          statusBadgeClassName=""
          clientSlug="krusty-krab"
          canEdit
        />,
      )
      roots[1].render(<CampaignListActions plan={plan} />)
    })
  })

  afterEach(() => {
    act(() => roots.forEach((r) => r.unmount()))
    card.remove()
    row.remove()
    vi.unstubAllGlobals()
  })

  it("has the same buttons", () => {
    expect(buttons(row)).toEqual(buttons(card))
    expect(buttons(row).map((b) => b.label)).toEqual(["Open", "Download"])
  })

  it("Open offers the same version and campaign choices", async () => {
    const fromCard = await menuItems(card, "Open")
    const fromRow = await menuItems(row, "Open")
    expect(fromRow).toEqual(fromCard)
    expect(fromRow).toEqual(["Edit media plan · v3", "View campaign"])
  })

  it("names the row's actions for screen readers", () => {
    expect(row.querySelector("[role='group']")?.getAttribute("aria-label")).toBe(
      "Actions for Krabby Patty Summer",
    )
  })

  it("the Campaigns page table still renders these actions", () => {
    const page = readFileSync(path.join(process.cwd(), "app/mediaplans/page.tsx"), "utf8")
    expect(page).toMatch(/<CampaignListActions\b/)
  })
})
