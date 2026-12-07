/**
 * S3 A2.4: Step 04 is one component on both pages, and both now show the
 * flight dates warning inline (edit had it only in the save rail).
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const seen: { exports?: Record<string, unknown> } = {}
vi.mock("@/components/dashboard/CampaignExportsSection", () => ({
  CampaignExportsSection: (props: Record<string, unknown>) => {
    seen.exports = props
    return <div>exports</div>
  },
}))

const { PlanReviewStep } = await import("../PlanReviewStep")
const { datesOutsideCampaignText } = await import("../builderIssues")

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function render(mode: "create" | "edit", mbaNumber: string | undefined, offendingCount: number) {
  act(() =>
    root.render(
      <PlanReviewStep
        mode={mode}
        mbaNumber={mbaNumber}
        lineItemCount={4}
        isBusy={false}
        dateWarning={{ hasViolation: offendingCount > 0, offendingCount }}
      />
    )
  )
}

describe("PlanReviewStep", () => {
  it("shows the dates warning on both pages", () => {
    for (const mode of ["create", "edit"] as const) {
      render(mode, "ACM001", 2)
      expect(host.textContent).toContain("2 line items have flight dates outside the campaign window")
      render(mode, "ACM001", 0)
      expect(host.textContent).not.toContain("flight dates")
    }
  })

  it("passes the MBA number, or a dash before one exists", () => {
    render("create", "  ", 0)
    expect(seen.exports).toMatchObject({ mbaNumber: "—", lineItemCount: 4, isBusy: false, variant: "inline" })
    render("edit", "ACM001", 0)
    expect(seen.exports).toMatchObject({ mbaNumber: "ACM001" })
  })

  it("marks only create's section as a create step", () => {
    render("create", "ACM001", 0)
    expect(host.querySelector("#review-export")?.hasAttribute("data-create-step")).toBe(true)
    render("edit", "ACM001", 0)
    expect(host.querySelector("#review-export")?.hasAttribute("data-create-step")).toBe(false)
  })

  it("words one line and many", () => {
    expect(datesOutsideCampaignText(1)).toBe("1 line item has flight dates outside the campaign window")
    expect(datesOutsideCampaignText(3)).toBe("3 line items have flight dates outside the campaign window")
  })
})
